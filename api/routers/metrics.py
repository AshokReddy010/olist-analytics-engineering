"""Metrics from the semantic layer: the catalog of definitions and their pre-computed values."""
from __future__ import annotations

from datetime import date

from fastapi import APIRouter, HTTPException, Query, Request

from ..deps import get_db
from ..schemas import Grain, MetricDetail, MetricSummary, MetricValues, Point, Problem, Series

router = APIRouter(tags=["metrics"])
VOLUME_METRIC = {"orders": "orders", "leads": "leads"}   # what "largest group" means for each semantic model


def metric_row(request: Request, name: str) -> dict:
    found = get_db(request).rows("select * from metric_definitions where name = ?", [name])
    if not found:
        raise HTTPException(404, f"unknown metric '{name}'; see /api/metrics")
    return found[0]

@router.get("/api/metrics", response_model=list[MetricSummary], tags=["metrics"])
def list_metrics(request: Request) -> list[MetricSummary]:
    rows = get_db(request).rows("select name, label, description, type, semantic_model from metric_definitions "
                            "order by semantic_model desc, name")
    return [MetricSummary(**r) for r in rows]

@router.get("/api/metrics/{name}", response_model=MetricDetail, responses={404: {"model": Problem}},
         tags=["metrics"])
def metric_detail(request: Request, name: str) -> MetricDetail:
    m = metric_row(request, name)
    grains = [r["grain"] for r in get_db(request).rows(
        "select distinct grain from metric_values where metric = ? order by grain", [name])]
    dims: dict[str, list[str]] = {}
    for r in get_db(request).rows("select dimension, list(distinct dimension_value order by dimension_value) v "
                              "from metric_values where metric = ? and dimension <> '' group by dimension",
                              [name]):
        dims[r["dimension"]] = r["v"]
    return MetricDetail(**m, grains=grains, dimensions=dims)

@router.get("/api/metrics/{name}/values", response_model=MetricValues, responses={404: {"model": Problem}},
         tags=["metrics"])
def metric_values(
    request: Request,
    name: str,
    grain: Grain = "month",
    dimension: str = Query("", description="A breakdown from /api/metrics/{name}, or empty for the total."),
    values: str = Query("", description="Comma-separated dimension values to keep (default: the top 8)."),
    start: date | None = None,
    end: date | None = None,
) -> MetricValues:
    m = metric_row(request, name)
    where, params = ["metric = ?", "grain = ?", "dimension = ?"], [name, grain, dimension]
    if start:
        where.append("period >= ?")
        params.append(start)
    if end:
        where.append("period <= ?")
        params.append(end)
    rows = get_db(request).rows(f"select dimension_value, period, value from metric_values where {' and '.join(where)} "
                            "order by dimension_value, period", params)
    if not rows:
        known = get_db(request).rows("select 1 from metric_values where metric = ? and dimension = ? limit 1",
                                 [name, dimension])
        if not known:
            raise HTTPException(404, f"'{dimension}' is not a breakdown of '{name}'")
    keep = [v.strip() for v in values.split(",") if v.strip()]
    by: dict[str, list[Point]] = {}
    for r in rows:
        by.setdefault(r["dimension_value"], []).append(Point(period=r["period"], value=r["value"]))
    if dimension:
        if keep:
            by = {k: v for k, v in by.items() if k in keep}
        else:          # the 8 largest groups, so a chart stays readable
            by = {k: by[k] for k in largest_groups(request, m["semantic_model"], name, grain, dimension, by)}
    return MetricValues(metric=name, label=m["label"], grain=grain, dimension=dimension,
                        series=[Series(dimension_value=k, points=v) for k, v in by.items()])

def largest_groups(request: Request, model: str, name: str, grain: str, dimension: str,
                   by: dict[str, list[Point]]) -> list[str]:
    """The 8 groups with the most volume (orders or leads), not the largest metric values: for a rate, summing
    the rate would favour tiny groups with a few lucky periods."""
    volume = VOLUME_METRIC.get(model, name)
    rows = get_db(request).rows("select dimension_value, sum(value) total from metric_values where metric = ? "
                            "and grain = ? and dimension = ? group by 1", [volume, grain, dimension])
    size = {r["dimension_value"]: r["total"] or 0 for r in rows}
    if not size:
        size = {k: sum(abs(p.value or 0) for p in v) for k, v in by.items()}
    return sorted(by, key=lambda k: -size.get(k, 0))[:8]
