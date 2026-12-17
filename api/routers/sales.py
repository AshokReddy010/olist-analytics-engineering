"""Sales: revenue and orders over time, broken down, and two periods compared."""
from __future__ import annotations

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from ..db import ServingDB
from ..deps import get_db
from ..filters import REVENUE, VALID_ORDER, Filters, filters, order_where

router = APIRouter(prefix="/api/sales", tags=["sales"])
Grain = Literal["day", "week", "month", "quarter"]
By = Literal["none", "category", "state", "payment_type"]


class SalesPoint(BaseModel):
    period: date
    group: str
    revenue: float
    orders: int


class Breakdown(BaseModel):
    group: str
    revenue: float
    orders: int
    aov: float | None
    share: float


class Comparison(BaseModel):
    a: dict
    b: dict
    by_category: list[dict]


def _group_expr(by: str) -> tuple[str, str]:
    """SQL for the group column and the join it needs."""
    if by == "category":
        return "i.category_name", "join order_items i using (order_id)"
    if by == "state":
        return "o.customer_state", ""
    if by == "payment_type":
        return "coalesce(o.main_payment_type, 'unknown')", ""
    return "'all'", ""


@router.get("/timeseries", response_model=list[SalesPoint])
def timeseries(grain: Grain = "month", by: By = "none", top: int = Query(6, ge=1, le=12),
               f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> list[SalesPoint]:
    where, params = order_where(f)
    group, join = _group_expr(by)
    # with a category breakdown, revenue is the items' price plus freight in that category, not the whole order
    revenue = ("case when not o.is_cancelled then i.item_price + i.freight_value else 0 end"
               if by == "category" else REVENUE)
    orders = "count(distinct case when not o.is_cancelled then o.order_id end)" if by == "category" \
        else f"sum({VALID_ORDER})"
    label = group
    if by != "none":
        # the top groups by revenue keep their name; everything else is summed as "other" so the stack adds up
        label = f"""case when {group} in (select g from (select {group} g, sum({revenue}) r from orders o {join}
                   where {where} group by 1 order by r desc limit {int(top)})) then {group} else 'other' end"""
        params = params + params
    rows = db.rows(f"""
        select cast(date_trunc('{grain}', o.purchase_date) as date) period, {label} "group",
               sum({revenue}) revenue, {orders} orders
        from orders o {join} where {where} group by 1, 2 order by 1, 2""", params)
    return [SalesPoint(period=r["period"], group=str(r["group"]), revenue=float(r["revenue"] or 0),
                       orders=int(r["orders"] or 0)) for r in rows]


@router.get("/breakdown", response_model=list[Breakdown])
def breakdown(by: By = "category", limit: int = Query(25, ge=1, le=100),
              f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> list[Breakdown]:
    if by == "none":
        raise HTTPException(422, "choose a breakdown: category, state or payment_type")
    where, params = order_where(f)
    group, join = _group_expr(by)
    revenue = ("case when not o.is_cancelled then i.item_price + i.freight_value else 0 end"
               if by == "category" else REVENUE)
    orders = "count(distinct case when not o.is_cancelled then o.order_id end)" if by == "category" \
        else f"sum({VALID_ORDER})"
    rows = db.rows(f"""
        with g as (select {group} grp, sum({revenue}) revenue, {orders} orders
                   from orders o {join} where {where} group by 1)
        select grp, revenue, orders, revenue / nullif(orders, 0) aov, revenue / sum(revenue) over () share
        from g order by revenue desc limit {int(limit)}""", params)
    return [Breakdown(group=str(r["grp"]), revenue=float(r["revenue"] or 0), orders=int(r["orders"] or 0),
                      aov=float(r["aov"]) if r["aov"] is not None else None, share=float(r["share"] or 0))
            for r in rows]


@router.get("/compare", response_model=Comparison)
def compare(a_start: date, a_end: date, b_start: date, b_end: date, db: ServingDB = Depends(get_db)) -> Comparison:
    """Two periods side by side: totals and the categories that moved most."""
    if a_start > a_end or b_start > b_end:
        raise HTTPException(422, "each period must start before it ends")
    sql = f"""select sum({REVENUE}) revenue, sum({VALID_ORDER}) orders,
                     sum({REVENUE}) / nullif(sum({VALID_ORDER}), 0) aov, avg(o.review_score) avg_review,
                     avg(case when o.is_late then 1.0 when o.is_late = false then 0.0 end) late_rate
              from orders o where o.purchase_date between ? and ?"""
    a, b = db.one(sql, [a_start, a_end]), db.one(sql, [b_start, b_end])
    cats = db.rows("""
        with x as (
          select i.category_name c,
                 sum(case when o.purchase_date between ? and ? and not o.is_cancelled
                          then i.item_price + i.freight_value else 0 end) a,
                 sum(case when o.purchase_date between ? and ? and not o.is_cancelled
                          then i.item_price + i.freight_value else 0 end) b
          from orders o join order_items i using (order_id) group by 1)
        select c category, a revenue_a, b revenue_b, b - a change from x where a + b > 0
        order by abs(b - a) desc limit 10""", [a_start, a_end, b_start, b_end])
    clean = lambda d: {k: (float(v) if v is not None else None) for k, v in d.items()}  # noqa: E731
    return Comparison(a=clean(a), b=clean(b), by_category=[{**r, "revenue_a": float(r["revenue_a"]),
                                                            "revenue_b": float(r["revenue_b"]),
                                                            "change": float(r["change"])} for r in cats])
