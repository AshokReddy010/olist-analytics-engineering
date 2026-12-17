"""Forecast and what-if: a revenue forecast with its tested error, and the review score you would expect if
deliveries ran later or earlier."""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from ..db import ServingDB
from ..deps import get_db

router = APIRouter(prefix="/api", tags=["forecast"])


class ForecastPoint(BaseModel):
    period: str
    actual: float | None
    forecast: float | None
    low: float | None
    high: float | None


class Forecast(BaseModel):
    method: dict
    points: list[ForecastPoint]


class WhatIf(BaseModel):
    shift_days: int
    baseline_avg_review: float
    scenario_avg_review: float
    baseline_late_rate: float
    scenario_late_rate: float
    baseline_negative_share: float
    scenario_negative_share: float
    note: str


@router.get("/forecast/revenue", response_model=Forecast)
def revenue_forecast(db: ServingDB = Depends(get_db)) -> Forecast:
    info = json.loads(db.one("select info from forecast_info")["info"])
    rows = db.rows("select strftime(period, '%Y-%m') period, actual, forecast, low, high from revenue_forecast "
                   "order by 1")
    return Forecast(method=info, points=[ForecastPoint(**r) for r in rows])


@router.get("/whatif/delivery", response_model=WhatIf)
def delivery_whatif(shift_days: int = Query(-2, ge=-10, le=10, description="Move every delivery this many days "
                                                                          "earlier (negative) or later (positive)."),
                    db: ServingDB = Depends(get_db)) -> WhatIf:
    """Every delivery moves by shift_days; each order then takes the average review (and negative share) observed
    for orders that arrived that many days from the promise. An association, not a causal estimate."""
    curve = {r["delivery_delta_days"]: r for r in db.rows("select * from delivery_review_curve")}
    lo, hi = min(curve), max(curve)
    total = sum(r["orders"] for r in curve.values())

    def at(delta):
        return curve[max(lo, min(hi, delta))]

    base_r = sum(r["orders"] * r["avg_review_score"] for r in curve.values()) / total
    base_n = sum(r["orders"] * r["negative_share"] for r in curve.values()) / total
    base_l = sum(r["orders"] for d, r in curve.items() if d > 0) / total
    scen_r = sum(r["orders"] * at(d + shift_days)["avg_review_score"] for d, r in curve.items()) / total
    scen_n = sum(r["orders"] * at(d + shift_days)["negative_share"] for d, r in curve.items()) / total
    scen_l = sum(r["orders"] for d, r in curve.items() if d + shift_days > 0) / total
    return WhatIf(shift_days=shift_days, baseline_avg_review=base_r, scenario_avg_review=scen_r,
                  baseline_late_rate=base_l, scenario_late_rate=scen_l, baseline_negative_share=base_n,
                  scenario_negative_share=scen_n,
                  note="Uses the observed link between delivery timing and reviews; it is an association, "
                       "not a promise of cause and effect.")
