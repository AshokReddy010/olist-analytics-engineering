"""Reviews: the score distribution, the link to delivery delays, and a search over the written comments."""
from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from ..db import ServingDB
from ..deps import get_db
from ..filters import Filters, filters

router = APIRouter(prefix="/api/reviews", tags=["reviews"])


def _review_where(f: Filters) -> tuple[str, list]:
    where = ["r.purchase_month between date_trunc('month', cast(? as date)) and ?"]
    params: list = [f.start, f.end]
    if f.state:
        where.append("r.customer_state = ?")
        params.append(f.state)
    return " and ".join(where), params


class Summary(BaseModel):
    reviews: int
    with_comment: int
    avg_score: float
    distribution: list[dict]
    by_delay: list[dict]
    monthly: list[dict]


class ReviewRow(BaseModel):
    review_id: str
    order_id: str
    review_score: int
    comment_title: str | None
    comment_message: str | None
    review_created_date: date | None
    customer_state: str | None
    is_late: bool | None
    delivery_delta_days: int | None


class ReviewPage(BaseModel):
    total: int
    limit: int
    offset: int
    items: list[ReviewRow]


@router.get("/summary", response_model=Summary)
def summary(f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> Summary:
    where, params = _review_where(f)
    head = db.one(f"select count(*) reviews, count(*) filter (where has_comment) with_comment, "
                  f"avg(review_score) avg_score from reviews r where {where}", params)
    dist = db.rows(f"select review_score score, count(*) reviews, count(*) / sum(count(*)) over () share "
                   f"from reviews r where {where} group by 1 order by 1", params)
    by_delay = db.rows(f"""
        select case when not coalesce(r.is_late, false) and r.delivery_delta_days <= -8 then '8+ days early'
                    when not coalesce(r.is_late, false) then 'Up to a week early or on time'
                    when r.delivery_delta_days <= 3 then '1 to 3 days late'
                    when r.delivery_delta_days <= 7 then '4 to 7 days late'
                    else '8+ days late' end bucket,
               min(r.delivery_delta_days) sort_key, count(*) reviews, avg(r.review_score) avg_score,
               avg(case when r.is_negative then 1.0 else 0 end) negative_share
        from reviews r where {where} and r.delivery_delta_days is not null group by 1 order by sort_key""", params)
    monthly = db.rows(f"""select strftime(r.purchase_month, '%Y-%m') period, avg(review_score) avg_score,
                                 count(*) reviews from reviews r where {where} group by 1 order by 1""", params)
    return Summary(reviews=head["reviews"], with_comment=head["with_comment"], avg_score=float(head["avg_score"] or 0),
                   distribution=[{**d, "share": float(d["share"])} for d in dist],
                   by_delay=[{k: v for k, v in d.items() if k != "sort_key"} for d in by_delay], monthly=monthly)


@router.get("", response_model=ReviewPage)
def search(q: str = Query("", max_length=60, description="Words to find in the title or comment (Portuguese)."),
           score: int | None = Query(None, ge=1, le=5), late_only: bool = False, comments_only: bool = True,
           limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0),
           f: Filters = Depends(filters), db: ServingDB = Depends(get_db)) -> ReviewPage:
    where, params = _review_where(f)
    extra = []
    if comments_only:
        extra.append("r.has_comment")
    if q.strip():
        extra.append("(r.comment_message ilike ? or r.comment_title ilike ?)")
        like = f"%{q.strip()}%"
        params += [like, like]
    if score is not None:
        extra.append("r.review_score = ?")
        params.append(score)
    if late_only:
        extra.append("r.is_late")
    w = " and ".join([where, *extra])
    total = db.one(f"select count(*) n from reviews r where {w}", params)["n"]
    rows = db.rows(f"""select review_id, order_id, review_score, comment_title, comment_message, review_created_date,
                              customer_state, is_late, delivery_delta_days
                       from reviews r where {w} order by review_created_date desc, review_id limit ? offset ?""",
                   [*params, limit, offset])
    return ReviewPage(total=total, limit=limit, offset=offset, items=[ReviewRow(**r) for r in rows])
