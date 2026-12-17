"""Global search behind Ctrl+K: orders, sellers, customers and products by id prefix, categories, states and metrics
by name."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from ..db import ServingDB
from ..deps import get_db

router = APIRouter(prefix="/api", tags=["search"])
STATES = {"AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR",
          "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"}


@router.get("/search")
def search(q: str = Query(..., min_length=2, max_length=60), db: ServingDB = Depends(get_db)) -> list[dict]:
    term = q.strip().lower()
    out: list[dict] = []
    if term.upper() in STATES:
        out.append({"type": "state", "id": term.upper(), "label": f"State {term.upper()}",
                    "link": f"#delivery?state={term.upper()}"})
    like = f"%{term.replace(' ', '_')}%"
    for r in db.rows("select name, label from metric_definitions where name ilike ? or label ilike ? limit 5",
                     [like, f"%{term}%"]):
        out.append({"type": "metric", "id": r["name"], "label": r["label"], "link": f"#metrics?metric={r['name']}"})
    for r in db.rows("select distinct category_name c from products where category_name ilike ? order by 1 limit 6",
                     [like]):
        out.append({"type": "category", "id": r["c"], "label": r["c"].replace("_", " "),
                    "link": f"#products?category={r['c']}"})
    if all(ch in "0123456789abcdef" for ch in term) and len(term) >= 4:
        for table, kind, key, link in (("orders", "order", "order_id", "#orders?id="),
                                       ("seller_scorecard", "seller", "seller_id", "#sellers?id="),
                                       ("customers", "customer", "customer_unique_id", "#customers?id="),
                                       ("products", "product", "product_id", "#products?product=")):
            for r in db.rows(f"select {key} k from {table} where {key} like ? order by 1 limit 3", [term + "%"]):
                out.append({"type": kind, "id": r["k"], "label": f"{kind.title()} {r['k'][:12]}…",
                            "link": link + r["k"]})
    return out[:20]
