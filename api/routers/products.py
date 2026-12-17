"""Products and categories: a category leaderboard and one category or product in detail."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel

from ..db import ServingDB
from ..deps import get_db
from ..filters import Filters, filters, order_where

router = APIRouter(prefix="/api", tags=["products"])
CAT_SORTS = {"revenue": "revenue", "orders": "orders", "review": "avg_review", "late": "late_rate",
             "freight": "freight_share", "price": "avg_price"}

ITEM_REVENUE = "case when not o.is_cancelled then i.item_price + i.freight_value else 0 end"


class Category(BaseModel):
    category: str
    revenue: float
    orders: int
    items: int
    sellers: int
    avg_price: float
    freight_share: float
    avg_review: float | None
    late_rate: float | None
    share: float


class CategoryDetail(BaseModel):
    category: Category
    trend: list[dict]
    top_products: list[dict]
    top_sellers: list[dict]
    states: list[dict]


CATEGORY_SQL = f"""
    select i.category_name category, sum({ITEM_REVENUE}) revenue,
           count(distinct case when not o.is_cancelled then o.order_id end) orders, count(*) items,
           count(distinct i.seller_id) sellers, avg(i.item_price) avg_price,
           sum(i.freight_value) / nullif(sum(i.item_price + i.freight_value), 0) freight_share,
           avg(o.review_score) avg_review,
           avg(case when o.is_late then 1.0 when o.is_late = false then 0.0 end) late_rate
    from orders o join order_items i using (order_id) where {{where}} group by 1"""


def _category(r: dict, total: float) -> Category:
    return Category(**{k: (float(v) if hasattr(v, "as_tuple") else v) for k, v in r.items()},
                    share=float(r["revenue"]) / total if total else 0)


@router.get("/categories", response_model=list[Category])
def categories(sort: Literal["revenue", "orders", "review", "late", "freight", "price"] = "revenue",
               order: Literal["asc", "desc"] = "desc", min_orders: int = Query(50, ge=0),
               f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> list[Category]:
    where, params = order_where(f)
    rows = db.rows(f"select * from ({CATEGORY_SQL.format(where=where)}) where orders >= ? "
                   f"order by {CAT_SORTS[sort]} {order} nulls last", [*params, min_orders])
    total = sum(float(r["revenue"]) for r in rows)
    return [_category(r, total) for r in rows]


@router.get("/categories/{name}", response_model=CategoryDetail, responses={404: {"description": "Unknown"}})
def category(name: str = Path(max_length=80), f: Filters = Depends(filters),
             db: ServingDB = Depends(get_db)) -> CategoryDetail:
    where, params = order_where(f)
    rows = db.rows(f"select * from ({CATEGORY_SQL.format(where=where)}) where category = ?", [*params, name])
    if not rows:
        raise HTTPException(404, f"no orders in category '{name}' for these filters")
    total = db.one(f"select sum({ITEM_REVENUE}) t from orders o join order_items i using (order_id) where {where}",
                   params)["t"]
    scope = f"from orders o join order_items i using (order_id) where {where} and i.category_name = ?"
    p = [*params, name]
    trend = db.rows(f"""select cast(date_trunc('month', o.purchase_date) as date) period, sum({ITEM_REVENUE}) revenue,
                               count(distinct o.order_id) orders, avg(o.review_score) avg_review {scope}
                        group by 1 order by 1""", p)
    top_products = db.rows(f"""select i.product_id, count(*) units, sum({ITEM_REVENUE}) revenue,
                                      avg(i.item_price) avg_price, avg(o.review_score) avg_review {scope}
                               group by 1 order by revenue desc limit 10""", p)
    top_sellers = db.rows(f"""select i.seller_id, any_value(i.seller_state_at_sale) seller_state, count(*) units,
                                     sum({ITEM_REVENUE}) revenue {scope}
                              group by 1 order by revenue desc limit 10""", p)
    states = db.rows(f"""select o.customer_state state, count(distinct o.order_id) orders,
                                sum({ITEM_REVENUE}) revenue {scope} group by 1 order by revenue desc""", p)
    fl = lambda rs: [{k: (float(v) if hasattr(v, "as_tuple") else v) for k, v in r.items()} for r in rs]  # noqa: E731
    return CategoryDetail(category=_category(rows[0], float(total or 0)), trend=fl(trend),
                          top_products=fl(top_products), top_sellers=fl(top_sellers), states=fl(states))


@router.get("/products/{product_id}", responses={404: {"description": "Unknown product"}})
def product(product_id: str = Path(pattern=r"^[0-9a-f]{32}$"), db: ServingDB = Depends(get_db)) -> dict:
    p = db.one("select * from products where product_id = ?", [product_id])
    if not p:
        raise HTTPException(404, f"product '{product_id}' not found")
    sales = db.one(f"""select count(*) units, sum({ITEM_REVENUE}) revenue, avg(i.item_price) avg_price,
                              avg(o.review_score) avg_review, count(distinct i.seller_id) sellers,
                              min(o.purchase_date) first_sold, max(o.purchase_date) last_sold
                       from order_items i join orders o using (order_id) where i.product_id = ?""", [product_id])
    monthly = db.rows("""select cast(date_trunc('month', o.purchase_date) as date) period, count(*) units
                         from order_items i join orders o using (order_id) where i.product_id = ?
                         group by 1 order by 1""", [product_id])
    fl = lambda d: {k: (float(v) if hasattr(v, "as_tuple") else v) for k, v in d.items()}  # noqa: E731
    return {"product": fl(p), "sales": fl(sales), "monthly": monthly}
