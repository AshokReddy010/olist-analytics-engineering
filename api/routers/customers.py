"""Customers: RFM segments, cohort retention, new against returning, and one customer's history."""
from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel

from ..db import ServingDB
from ..deps import get_db
from ..filters import REVENUE, Filters, filters, order_where

router = APIRouter(prefix="/api/customers", tags=["customers"])
SEGMENT_ORDER = ["Champions", "Loyal, slipping", "New, high value", "New", "Needs attention", "At risk, high value",
                 "Hibernating"]
SEGMENT_ACTION = {
    "Champions": "Reward them: early access, loyalty perks.",
    "Loyal, slipping": "Win them back before they go quiet: a personal offer.",
    "New, high value": "Make the second order easy: recommendations, free freight.",
    "New": "Onboard: delivery updates and a first-review request.",
    "Needs attention": "A reminder with a time-limited offer.",
    "At risk, high value": "Highest return on win-back spend: a strong offer now.",
    "Hibernating": "Low-cost reactivation only.",
}


class Segment(BaseModel):
    segment: str
    customers: int
    share: float
    revenue: float
    avg_recency_days: float
    avg_order_value: float
    action: str


class CohortCell(BaseModel):
    cohort_month: date
    months_since_first_order: int
    cohort_size: int
    customers: int
    retention_rate: float


class NewReturning(BaseModel):
    period: date
    new_customers: int
    returning_customers: int


class CustomerDetail(BaseModel):
    customer: dict
    orders: list[dict]


@router.get("/segments", response_model=list[Segment])
def segments(db: ServingDB = Depends(get_db)) -> list[Segment]:
    rows = db.rows("""
        select segment, count(*) customers, count(*) / sum(count(*)) over () share, sum(lifetime_value) revenue,
               avg(recency_days) avg_recency_days, sum(lifetime_value) / sum(order_count) avg_order_value
        from customers where segment is not null group by 1""")
    by = {r["segment"]: r for r in rows}
    return [Segment(segment=s, customers=by[s]["customers"], share=float(by[s]["share"]),
                    revenue=float(by[s]["revenue"]), avg_recency_days=float(by[s]["avg_recency_days"]),
                    avg_order_value=float(by[s]["avg_order_value"]), action=SEGMENT_ACTION[s])
            for s in SEGMENT_ORDER if s in by]


@router.get("/cohorts", response_model=list[CohortCell])
def cohorts(db: ServingDB = Depends(get_db)) -> list[CohortCell]:
    rows = db.rows("""select cohort_month, months_since_first_order, cohort_size, active_customers customers,
                             retention_rate
                      from cohort_retention where cohort_month between '2017-01-01' and '2018-08-01' order by 1, 2""")
    return [CohortCell(**{**r, "retention_rate": float(r["retention_rate"])}) for r in rows]


@router.get("/new-vs-returning", response_model=list[NewReturning])
def new_vs_returning(f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> list[NewReturning]:
    where, params = order_where(f)
    rows = db.rows(f"""
        select cast(date_trunc('month', o.purchase_date) as date) period,
               count(distinct o.customer_unique_id) filter (where o.is_first_order) new_customers,
               count(distinct o.customer_unique_id) filter (where not o.is_first_order) returning_customers
        from orders o where {where} and not o.is_cancelled group by 1 order by 1""", params)
    return [NewReturning(**r) for r in rows]


@router.get("/{customer_id}", response_model=CustomerDetail, responses={404: {"description": "Unknown customer"}})
def customer(customer_id: str = Path(pattern=r"^[0-9a-f]{32}$"), db: ServingDB = Depends(get_db)) -> CustomerDetail:
    c = db.one("select * from customers where customer_unique_id = ?", [customer_id])
    if not c:
        raise HTTPException(404, f"customer '{customer_id}' not found")
    orders = db.rows(f"""select o.order_id, o.purchased_at, o.order_status, o.order_value, {REVENUE} revenue,
                               o.review_score, o.is_late
                        from orders o where o.customer_unique_id = ? order by o.purchased_at""", [customer_id])
    fl = lambda d: {k: (float(v) if hasattr(v, "as_tuple") else v) for k, v in d.items()}  # noqa: E731
    return CustomerDetail(customer=fl(c), orders=[fl(o) for o in orders])
