"""Sellers: the scorecard against marketplace standards, one seller in detail, two sellers compared, and the SCD2
version history."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel

from ..db import ServingDB
from ..deps import get_db

router = APIRouter(prefix="/api/sellers", tags=["sellers"])
SELLER_ID = r"^[0-9a-f]{32}$"
SORTS = {"revenue": "revenue", "orders": "orders", "late_shipment": "late_shipment_rate",
         "late_delivery": "late_delivery_rate", "review": "avg_review_score", "negative": "negative_review_rate"}
STANDARDS = {"late_shipment_rate": 0.05, "late_delivery_rate": 0.10, "negative_review_rate": 0.15,
             "cancellation_rate": 0.02, "min_orders_for_status": 10}   # mirrors var seller_standards in dbt


class ScoreRow(BaseModel):
    seller_id: str
    seller_city: str | None
    seller_state: str | None
    standing: str
    orders: int
    revenue: float
    late_shipment_rate: float | None
    late_delivery_rate: float | None
    negative_review_rate: float | None
    cancellation_rate: float | None
    avg_review_score: float | None


class ScorePage(BaseModel):
    total: int
    limit: int
    offset: int
    standings: dict[str, int]
    standards: dict[str, float]
    items: list[ScoreRow]


class ChangedSeller(BaseModel):
    seller_id: str
    versions: int
    current_state: str
    first_state: str


class Page(BaseModel):
    total: int
    limit: int
    offset: int
    items: list[ChangedSeller]


def _f(d: dict) -> dict:
    return {k: (float(v) if hasattr(v, "as_tuple") else v) for k, v in d.items()}


@router.get("/scorecard", response_model=ScorePage)
def scorecard(standing: Literal["all", "good standing", "needs attention", "at risk", "not rated"] = "all",
              state: str | None = Query(None, pattern=r"^[A-Z]{2}$"),
              q: str = Query("", max_length=32, pattern=r"^[0-9a-f]*$", description="Start of a seller id."),
              sort: Literal["revenue", "orders", "late_shipment", "late_delivery", "review", "negative"] = "revenue",
              order: Literal["asc", "desc"] = "desc", limit: int = Query(25, ge=1, le=100),
              offset: int = Query(0, ge=0), db: ServingDB = Depends(get_db)) -> ScorePage:
    where, params = ["1 = 1"], []
    if standing != "all":
        where.append("standing = ?")
        params.append(standing)
    if state:
        where.append("seller_state = ?")
        params.append(state)
    if q:
        where.append("seller_id like ?")
        params.append(q + "%")
    w = " and ".join(where)
    total = db.one(f"select count(*) n from seller_scorecard where {w}", params)["n"]
    rows = db.rows(f"""select seller_id, seller_city, seller_state, standing, orders, revenue, late_shipment_rate,
                              late_delivery_rate, negative_review_rate, cancellation_rate, avg_review_score
                       from seller_scorecard where {w} order by {SORTS[sort]} {order} nulls last, seller_id
                       limit ? offset ?""", [*params, limit, offset])
    counts = {r["standing"]: r["n"] for r in db.rows("select standing, count(*) n from seller_scorecard group by 1")}
    return ScorePage(total=total, limit=limit, offset=offset, standings=counts, standards=STANDARDS,
                     items=[ScoreRow(**_f(r)) for r in rows])


@router.get("/changed", response_model=Page)
def changed_sellers(limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0),
                    db: ServingDB = Depends(get_db)) -> Page:
    base = "from seller_history group by seller_id having count(*) > 1"
    total = db.one(f"select count(*) n from (select seller_id {base})")["n"]
    rows = db.rows(f"""select seller_id, count(*) versions, arg_max(seller_state, version) current_state,
                              arg_min(seller_state, version) first_state {base}
                       order by versions desc, seller_id limit ? offset ?""", [limit, offset])
    return Page(total=total, limit=limit, offset=offset, items=[ChangedSeller(**r) for r in rows])


@router.get("/compare")
def compare(ids: str = Query(..., pattern=r"^[0-9a-f]{32}(,[0-9a-f]{32}){1,3}$",
                             description="2 to 4 seller ids, comma-separated."),
            db: ServingDB = Depends(get_db)) -> list[dict]:
    out = []
    for sid in ids.split(","):
        s = db.one("select * from seller_scorecard where seller_id = ?", [sid])
        if not s:
            raise HTTPException(404, f"seller '{sid}' not found")
        monthly = db.rows("""select cast(date_trunc('month', o.purchase_date) as date) period,
                                    sum(i.item_price) revenue, count(distinct o.order_id) orders
                             from order_items i join orders o using (order_id)
                             where i.seller_id = ? and not o.is_cancelled group by 1 order by 1""", [sid])
        out.append({"seller": _f(s), "monthly": [_f(m) for m in monthly]})
    return out


@router.get("/{seller_id}", responses={404: {"description": "Unknown seller"}})
def seller(seller_id: str = Path(pattern=SELLER_ID), db: ServingDB = Depends(get_db)) -> dict:
    s = db.one("select * from seller_scorecard where seller_id = ?", [seller_id])
    if not s:
        raise HTTPException(404, f"seller '{seller_id}' not found")
    scope = "from order_items i join orders o using (order_id) where i.seller_id = ?"
    monthly = db.rows(f"""select cast(date_trunc('month', o.purchase_date) as date) period,
                                 sum(case when not o.is_cancelled then i.item_price else 0 end) revenue,
                                 count(distinct o.order_id) orders,
                                 avg(case when i.is_shipped_late then 1.0 when not i.is_shipped_late then 0.0 end)
                                     late_shipment_rate
                          {scope} group by 1 order by 1""", [seller_id])
    categories = db.rows(f"""select i.category_name, count(*) items, sum(i.item_price) revenue {scope}
                             group by 1 order by revenue desc limit 8""", [seller_id])
    states = db.rows(f"""select o.customer_state state, count(distinct o.order_id) orders,
                                avg(o.days_to_deliver) avg_days {scope} group by 1 order by orders desc""", [seller_id])
    history = db.rows("""select seller_sk, version, seller_city, seller_state, valid_from, valid_to, is_current
                         from seller_history where seller_id = ? order by version""", [seller_id])
    return {"seller": _f(s), "standards": STANDARDS, "monthly": [_f(m) for m in monthly],
            "categories": [_f(c) for c in categories], "states": [_f(x) for x in states], "history": history}


@router.get("/{seller_id}/history")
def seller_history(seller_id: str = Path(pattern=SELLER_ID), db: ServingDB = Depends(get_db)) -> dict:
    s = db.one("select order_count, revenue from sellers where seller_id = ?", [seller_id])
    if not s:
        raise HTTPException(404, f"seller '{seller_id}' not found")
    versions = db.rows("""select seller_sk, version, seller_city, seller_state, valid_from, valid_to, is_current
                          from seller_history where seller_id = ? order by version""", [seller_id])
    return {"seller_id": seller_id, "order_count": s["order_count"], "revenue": float(s["revenue"]),
            "versions": versions}
