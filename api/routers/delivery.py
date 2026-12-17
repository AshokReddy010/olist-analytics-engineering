"""Delivery and logistics: performance by state, the seller-to-customer route matrix, how accurate the delivery
promise is, and where the days go (approval, seller handling, transit)."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from ..db import ServingDB
from ..deps import get_db
from ..filters import Filters, filters, order_where

router = APIRouter(prefix="/api/delivery", tags=["delivery"])
LATE = "case when o.is_late then 1.0 when o.is_late = false then 0.0 end"


class StateRow(BaseModel):
    state: str
    orders: int
    avg_days: float | None
    median_days: float | None
    late_rate: float | None
    avg_review: float | None
    freight_share: float | None
    avg_promise_days: float | None


class Route(BaseModel):
    seller_state: str
    customer_state: str
    orders: int
    avg_days: float | None
    late_rate: float | None


class PromiseBucket(BaseModel):
    delta_days: int
    orders: int
    share: float
    avg_review: float | None


class Stage(BaseModel):
    period: str
    approve: float | None
    seller_handling: float | None
    transit: float | None
    total: float | None


@router.get("/states", response_model=list[StateRow])
def states(f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> list[StateRow]:
    where, params = order_where(f)
    rows = db.rows(f"""
        select o.customer_state state, count(*) orders, avg(o.days_to_deliver) avg_days,
               median(o.days_to_deliver) median_days, avg({LATE}) late_rate, avg(o.review_score) avg_review,
               sum(o.freight_value) / nullif(sum(o.order_value), 0) freight_share,
               avg(date_diff('day', o.purchase_date, o.estimated_delivery_date)) avg_promise_days
        from orders o where {where} and o.is_delivered and o.delivered_at is not null
        group by 1 order by orders desc""", params)
    return [StateRow(**{k: (float(v) if hasattr(v, "as_tuple") else v) for k, v in r.items()}) for r in rows]


@router.get("/routes", response_model=list[Route])
def routes(metric: Literal["orders", "days", "late"] = "days", min_orders: int = 30,
           f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> list[Route]:
    where, params = order_where(f)
    rows = db.rows(f"""
        select i.seller_state_at_sale seller_state, o.customer_state, count(distinct o.order_id) orders,
               avg(o.days_to_deliver) avg_days, avg({LATE}) late_rate
        from orders o join order_items i using (order_id)
        where {where} and o.is_delivered and o.delivered_at is not null and i.seller_state_at_sale is not null
        group by 1, 2 having count(distinct o.order_id) >= ? order by orders desc""", [*params, min_orders])
    del metric
    return [Route(**r) for r in rows]


@router.get("/promise", response_model=list[PromiseBucket])
def promise(f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> list[PromiseBucket]:
    """Days between the promised date and the delivery (negative = early), capped at ±30."""
    where, params = order_where(f)
    rows = db.rows(f"""
        with d as (select greatest(-30, least(30, o.delivery_delta_days)) delta, o.review_score
                   from orders o where {where} and o.is_delivered and o.delivered_at is not null)
        select delta delta_days, count(*) orders, count(*) / sum(count(*)) over () share,
               avg(review_score) avg_review from d group by 1 order by 1""", params)
    return [PromiseBucket(**{**r, "share": float(r["share"])}) for r in rows]


@router.get("/stages", response_model=list[Stage])
def stages(f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> list[Stage]:
    where, params = order_where(f)
    rows = db.rows(f"""
        select strftime(date_trunc('month', o.purchase_date), '%Y-%m') period, avg(o.days_to_approve) approve,
               avg(o.days_to_carrier) seller_handling, avg(o.days_in_transit) transit,
               avg(o.days_to_deliver) total
        from orders o where {where} and o.is_delivered and o.delivered_at is not null and o.days_to_carrier >= 0
          and o.days_in_transit >= 0
        group by 1 order by 1""", params)
    return [Stage(**r) for r in rows]
