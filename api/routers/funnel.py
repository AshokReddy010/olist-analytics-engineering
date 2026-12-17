"""Seller acquisition: the funnel by channel and segment, and the lead-scoring model served live."""
from __future__ import annotations

import json
import math
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..db import ServingDB
from ..deps import get_db

router = APIRouter(prefix="/api", tags=["funnel"])
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


class FunnelRow(BaseModel):
    origin: str
    leads: int
    closed_deals: int
    activated_sellers: int
    lead_to_close_rate: float
    close_to_activation_rate: float | None
    median_days_to_close: float | None
    revenue_from_channel: float


class LeadOptions(BaseModel):
    origins: list[str]
    landing_pages: list[str] = Field(description="The 20 busiest landing pages; any other page scores as 'other'.")
    weekdays: list[str]
    model: dict
    deciles: list[dict] = Field(description="Test-period leads by model decile: how many, and how many signed.")


class LeadInput(BaseModel):
    origin: str = Field(max_length=40)
    landing_page_id: str = Field(max_length=40)
    contact_date: date | None = None
    weekday: Literal["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] | None = None


class LeadScore(BaseModel):
    score: float = Field(description="Model score (a rank, not a probability: the model uses balanced weights).")
    decile: int = Field(description="1 = the best tenth of leads in the test period.")
    expected_close_rate: float = Field(description="How often test-period leads in this decile actually signed.")
    average_close_rate: float
    lift: float
    contributions: list[dict] = Field(description="What pushed the score up or down.")


@router.get("/funnel", response_model=list[FunnelRow])
def funnel(db: ServingDB = Depends(get_db)) -> list[FunnelRow]:
    return [FunnelRow(**r) for r in db.rows("select * from funnel_by_origin order by leads desc")]


@router.get("/funnel/segments")
def segments(by: Literal["business_segment", "lead_type", "business_type"] = "business_segment",
             db: ServingDB = Depends(get_db)) -> list[dict]:
    rows = db.rows(f"""select coalesce({by}, 'unknown') "group", count(*) signed,
                             count(*) filter (where is_activated) activated, median(days_to_close) median_days,
                             sum(seller_revenue) revenue
                      from lead_funnel where is_closed group by 1 order by signed desc""")
    return [{**r, "revenue": float(r["revenue"] or 0)} for r in rows]


@router.get("/lead-score/options", response_model=LeadOptions)
def options(db: ServingDB = Depends(get_db)) -> LeadOptions:
    info = json.loads(db.one("select info from lead_model_info")["info"])
    origins = [r["value"] for r in db.rows("select value from lead_model_weights where feature = 'origin' "
                                           "order by value")]
    deciles = db.rows("select decile, leads, closed, closed / leads close_rate from lead_model_deciles order by decile")
    return LeadOptions(origins=origins, landing_pages=info["top_landing_pages"], weekdays=WEEKDAYS,
                       deciles=[{**d, "close_rate": float(d["close_rate"])} for d in deciles],
                       model={k: info[k] for k in ("auc", "train_leads", "test_leads", "test_close_rate",
                                                   "trained_until", "tested_from")})


@router.post("/lead-score", response_model=LeadScore)
def score(lead: LeadInput, db: ServingDB = Depends(get_db)) -> LeadScore:
    info = json.loads(db.one("select info from lead_model_info")["info"])
    weekday = lead.weekday or (WEEKDAYS[lead.contact_date.weekday()] if lead.contact_date else None)
    if weekday is None:
        raise HTTPException(422, "give a contact_date or a weekday")
    page = lead.landing_page_id if lead.landing_page_id in info["top_landing_pages"] else "other"
    w = {(r["feature"], r["value"]): r["weight"] for r in db.rows("select * from lead_model_weights")}
    if ("origin", lead.origin) not in w:
        raise HTTPException(422, f"unknown origin '{lead.origin}'; see /api/lead-score/options")
    parts = [("Channel", lead.origin, w[("origin", lead.origin)]),
             ("Landing page", page, w.get(("landing_page_group", page), 0.0)),
             ("Weekday", weekday, w.get(("contact_weekday", weekday), 0.0))]
    logit = info["intercept"] + sum(p[2] for p in parts)
    s = 1 / (1 + math.exp(-logit))
    deciles = db.rows("select * from lead_model_deciles order by decile")
    decile = next((d for d in deciles if s >= d["min_score"]), deciles[-1])
    rate = decile["closed"] / decile["leads"]
    return LeadScore(score=s, decile=decile["decile"], expected_close_rate=rate,
                     average_close_rate=info["test_close_rate"], lift=rate / info["test_close_rate"],
                     contributions=[{"factor": f, "value": v, "weight": round(x, 3)} for f, v, x in parts])
