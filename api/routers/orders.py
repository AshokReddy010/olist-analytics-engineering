"""Orders: search the 99,441 orders with filters and sorting, and open one order in full."""
from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel

from ..db import ServingDB
from ..deps import get_db
from ..filters import Filters, filters, order_where

router = APIRouter(prefix="/api/orders", tags=["orders"])
SORTS = {"purchased": "o.purchased_at", "value": "o.order_value", "delivery": "o.days_to_deliver",
         "delay": "o.delivery_delta_days", "review": "o.review_score"}


class OrderRow(BaseModel):
    order_id: str
    purchased_at: datetime
    customer_state: str | None
    order_status: str
    item_count: int
    order_value: float
    main_payment_type: str | None
    days_to_deliver: int | None
    delivery_delta_days: int | None
    is_late: bool | None
    review_score: int | None


class OrderPage(BaseModel):
    total: int
    limit: int
    offset: int
    items: list[OrderRow]


class Step(BaseModel):
    step: str
    at: datetime | date | None
    days_from_purchase: float | None


class Item(BaseModel):
    order_item_number: int
    product_id: str
    category_name: str | None
    seller_id: str
    seller_state_at_sale: str | None
    item_price: float
    freight_value: float
    shipping_limit_at: datetime | None
    is_shipped_late: bool | None


class OrderDetail(BaseModel):
    order: dict
    timeline: list[Step]
    items: list[Item]
    review: dict | None


@router.get("", response_model=OrderPage)
def search_orders(
    q: str = Query("", max_length=32, pattern=r"^[0-9a-f]*$", description="Start of an order id."),
    status: str | None = Query(None, max_length=20),
    late_only: bool = False,
    min_value: float | None = Query(None, ge=0),
    max_value: float | None = Query(None, ge=0),
    review: int | None = Query(None, ge=1, le=5),
    sort: Literal["purchased", "value", "delivery", "delay", "review"] = "purchased",
    order: Literal["asc", "desc"] = "desc",
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0, le=100_000),
    f: Filters = Depends(filters),
    db: ServingDB = Depends(get_db),
) -> OrderPage:
    where, params = order_where(f)
    extra = []
    if q:
        extra.append("o.order_id like ?")
        params.append(q + "%")
    if status:
        extra.append("o.order_status = ?")
        params.append(status)
    if late_only:
        extra.append("o.is_late")
    if min_value is not None:
        extra.append("o.order_value >= ?")
        params.append(min_value)
    if max_value is not None:
        extra.append("o.order_value <= ?")
        params.append(max_value)
    if review is not None:
        extra.append("o.review_score = ?")
        params.append(review)
    full = " and ".join([where, *extra])
    total = db.one(f"select count(*) n from orders o where {full}", params)["n"]
    rows = db.rows(f"""
        select o.order_id, o.purchased_at, o.customer_state, o.order_status, o.item_count, o.order_value,
               o.main_payment_type, o.days_to_deliver, o.delivery_delta_days, o.is_late, o.review_score
        from orders o where {full}
        order by {SORTS[sort]} {order} nulls last, o.order_id limit ? offset ?""", [*params, limit, offset])
    return OrderPage(total=total, limit=limit, offset=offset,
                     items=[OrderRow(**{**r, "order_value": float(r["order_value"])}) for r in rows])


@router.get("/{order_id}", response_model=OrderDetail, responses={404: {"description": "Unknown order"}})
def order_detail(order_id: str = Path(pattern=r"^[0-9a-f]{32}$"), db: ServingDB = Depends(get_db)) -> OrderDetail:
    o = db.one("select * from orders where order_id = ?", [order_id])
    if not o:
        raise HTTPException(404, f"order '{order_id}' not found")
    purchased = o["purchased_at"]

    def days(t):
        if t is None:
            return None
        t = datetime.combine(t, datetime.min.time()) if isinstance(t, date) and not isinstance(t, datetime) else t
        return round((t - purchased).total_seconds() / 86400, 1)

    timeline = [Step(step=s, at=t, days_from_purchase=days(t)) for s, t in (
        ("Purchased", o["purchased_at"]), ("Payment approved", o["approved_at"]),
        ("Handed to carrier", o["shipped_at"]), ("Delivered", o["delivered_at"]),
        ("Promised delivery", o["estimated_delivery_date"]))]
    items = db.rows("""select order_item_number, product_id, category_name, seller_id, seller_state_at_sale,
                              item_price, freight_value, shipping_limit_at, is_shipped_late
                       from order_items where order_id = ? order by order_item_number""", [order_id])
    review = db.one("select review_score, comment_title, comment_message, review_created_date from reviews "
                    "where order_id = ? order by review_created_date desc limit 1", [order_id]) or None
    clean = {k: (float(v) if hasattr(v, "as_tuple") else v) for k, v in o.items()}
    return OrderDetail(order=clean, timeline=timeline,
                       items=[Item(**{**i, "item_price": float(i["item_price"]),
                                      "freight_value": float(i["freight_value"])}) for i in items],
                       review=review)
