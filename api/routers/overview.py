"""Executive overview: headline figures with the change on the previous period, the monthly trend and alerts."""
from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..db import ServingDB
from ..deps import get_db
from ..filters import REVENUE, VALID_ORDER, Filters, filters, order_where, shifted

router = APIRouter(prefix="/api/overview", tags=["overview"])


class Kpi(BaseModel):
    key: str
    label: str
    value: float | None
    previous: float | None = Field(description="The same figure over the period of equal length just before.")
    change: float | None = Field(description="Relative change for amounts, difference in points for rates.")
    unit: str
    better: str = Field(description="'up' when a higher value is better, 'down' when lower is better.")


class Kpis(BaseModel):
    start: date
    end: date
    previous_start: date
    previous_end: date
    comparable: bool = Field(description="False when the previous period holds too few orders (under 10% of this "
                                         "one) for a fair comparison; changes are then left empty.")
    kpis: list[Kpi]


class TrendPoint(BaseModel):
    period: date
    revenue: float
    orders: int
    late_rate: float | None
    avg_review: float | None


class Alert(BaseModel):
    severity: str
    title: str
    detail: str
    link: str


KPI_SQL = f"""
    select sum({REVENUE}) revenue, sum({VALID_ORDER}) orders,
           sum({REVENUE}) / nullif(sum({VALID_ORDER}), 0) aov,
           count(distinct o.customer_unique_id) customers,
           avg(case when o.is_late then 1.0 when o.is_late = false then 0.0 end) late_rate,
           avg(o.review_score) avg_review,
           avg(o.days_to_deliver) filter (where o.is_delivered) days_to_deliver,
           avg(case when o.is_cancelled then 1.0 else 0 end) cancel_rate
    from orders o where {{where}}"""
KPI_META = [
    ("revenue", "Revenue", "BRL", "up"), ("orders", "Orders", "count", "up"),
    ("aov", "Average order value", "BRL", "up"), ("customers", "Customers", "count", "up"),
    ("late_rate", "Late deliveries", "rate", "down"), ("avg_review", "Average review", "score", "up"),
    ("days_to_deliver", "Days to deliver", "days", "down"), ("cancel_rate", "Cancelled orders", "rate", "down"),
]


@router.get("/kpis", response_model=Kpis)
def kpis(f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> Kpis:
    prev = shifted(f)
    now_w, now_p = order_where(f)
    prev_w, prev_p = order_where(prev)
    a = db.one(KPI_SQL.format(where=now_w), now_p)
    b = db.one(KPI_SQL.format(where=prev_w), prev_p)
    comparable = bool(b.get("orders")) and b["orders"] >= 0.1 * (a.get("orders") or 0)
    out = []
    for key, label, unit, better in KPI_META:
        v, p = a.get(key), b.get(key)
        v = float(v) if v is not None else None
        p = float(p) if p is not None else None
        if not comparable or v is None or p in (None, 0):
            change = None
        elif unit == "rate":
            change = (v - p) * 100
        else:
            change = (v - p) / abs(p)
        out.append(Kpi(key=key, label=label, value=v, previous=p, change=change, unit=unit, better=better))
    return Kpis(start=f.start, end=f.end, previous_start=prev.start, previous_end=prev.end, comparable=comparable,
                kpis=out)


@router.get("/trend", response_model=list[TrendPoint])
def trend(f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> list[TrendPoint]:
    where, params = order_where(f)
    rows = db.rows(f"""
        select cast(date_trunc('month', o.purchase_date) as date) period, sum({REVENUE}) revenue,
               sum({VALID_ORDER}) orders,
               avg(case when o.is_late then 1.0 when o.is_late = false then 0.0 end) late_rate,
               avg(o.review_score) avg_review
        from orders o where {where} group by 1 order by 1""", params)
    return [TrendPoint(**{**r, "revenue": float(r["revenue"] or 0), "orders": int(r["orders"] or 0)}) for r in rows]


@router.get("/alerts", response_model=list[Alert])
def alerts(f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> list[Alert]:
    """Things a marketplace operator would want flagged, each computed from the filtered data."""
    where, params = order_where(f)
    out: list[Alert] = []
    for r in db.rows(f"""
            select o.customer_state state, count(*) n,
                   avg(case when o.is_late then 1.0 when o.is_late = false then 0.0 end) late
            from orders o where {where} and o.is_delivered group by 1 having count(*) >= 200
            order by late desc limit 3""", params):
        if r["late"] and r["late"] > 0.10:
            out.append(Alert(severity="high", title=f"{r['state']}: {r['late']:.0%} of deliveries late",
                             detail=f"{r['n']:,} delivered orders in the period; the marketplace standard is 10%.",
                             link=f"/delivery?state={r['state']}"))
    # Only the sellers behind the filtered orders; each seller's standing covers their whole history.
    risk = db.one(f"""select count(*) filter (where s.standing = 'at risk') at_risk,
                             count(*) filter (where s.standing <> 'not rated') rated
                      from seller_scorecard s
                      where s.seller_id in (select i.seller_id from order_items i join orders o using (order_id)
                                            where {where})""", params)
    at_risk = risk["at_risk"]
    if at_risk:
        out.append(Alert(severity="medium", title=f"{at_risk:,} of the sellers in this view fail two or more standards",
                         detail=f"Out of {risk['rated']:,} rated sellers behind these orders; standing covers each "
                                "seller's whole history.",
                         link="/sellers?standing=at%20risk"))
    for r in db.rows(f"""
            select i.category_name, count(distinct o.order_id) n, avg(o.review_score) review
            from orders o join order_items i using (order_id) where {where}
            group by 1 having count(distinct o.order_id) >= 300 order by review limit 1""", params):
        out.append(Alert(severity="low", title=f"Lowest-rated large category: {r['category_name'].replace('_', ' ')}",
                         detail=f"Average review {r['review']:.2f} across {r['n']:,} orders.",
                         link=f"/products?category={r['category_name']}"))
    return out
