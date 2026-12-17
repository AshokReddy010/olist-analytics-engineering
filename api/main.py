"""FastAPI application: the Olist metrics API and the explorer page.

Run locally:  uvicorn api.main:app --reload
Docs:         http://localhost:8000/docs  (OpenAPI, generated from api/schemas.py)
"""
from __future__ import annotations

import logging
import time
import uuid
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi import Path as PathParam
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from . import __version__
from .db import ServingDB
from .schemas import (
    ChangedSeller,
    FunnelRow,
    Grain,
    Health,
    MetricDetail,
    MetricSummary,
    MetricValues,
    Page,
    Point,
    Problem,
    SellerHistory,
    SellerVersion,
    Series,
)
from .settings import Settings

log = logging.getLogger("olist.api")
STATIC = Path(__file__).parent / "static"
VOLUME_METRIC = {"orders": "orders", "leads": "leads"}   # what "largest group" means for each semantic model


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.db = ServingDB(settings.serving_db)
        log.info("serving database opened: %s", settings.serving_db)
        yield
        app.state.db.close()

    app = FastAPI(
        title="Olist Metrics API",
        version=__version__,
        description=("Metrics defined once in the dbt semantic layer (MetricFlow), pre-computed into a read-only "
                     "serving database, plus the seller history (SCD2). Source: "
                     "github.com/AshokReddy010/olist-analytics-engineering"),
        lifespan=lifespan,
    )
    app.add_middleware(GZipMiddleware, minimum_size=1000)
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins), allow_methods=["GET"],
                       allow_headers=["*"])

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
        start = time.perf_counter()
        response: Response = await call_next(request)
        ms = (time.perf_counter() - start) * 1000
        response.headers["x-request-id"] = rid
        response.headers["server-timing"] = f"app;dur={ms:.1f}"
        if request.url.path.startswith("/api/") and response.status_code == 200:
            response.headers["cache-control"] = f"public, max-age={settings.cache_seconds}"
        log.info("%s %s %s %.1fms rid=%s", request.method, request.url.path, response.status_code, ms, rid)
        return response

    def db(request: Request) -> ServingDB:
        return request.app.state.db

    def metric_row(request: Request, name: str) -> dict:
        found = db(request).rows("select * from metric_definitions where name = ?", [name])
        if not found:
            raise HTTPException(404, f"unknown metric '{name}'; see /api/metrics")
        return found[0]

    @app.get("/api/health", response_model=Health, tags=["service"])
    def health(request: Request) -> Health:
        info = db(request).rows("select * from build_info")[0]
        return Health(status="ok", version=__version__, built_at=info["built_at"], metrics=info["metrics"],
                      metric_values=info["metric_values"])

    @app.get("/api/metrics", response_model=list[MetricSummary], tags=["metrics"])
    def list_metrics(request: Request) -> list[MetricSummary]:
        rows = db(request).rows("select name, label, description, type, semantic_model from metric_definitions "
                                "order by semantic_model desc, name")
        return [MetricSummary(**r) for r in rows]

    @app.get("/api/metrics/{name}", response_model=MetricDetail, responses={404: {"model": Problem}},
             tags=["metrics"])
    def metric_detail(request: Request, name: str) -> MetricDetail:
        m = metric_row(request, name)
        grains = [r["grain"] for r in db(request).rows(
            "select distinct grain from metric_values where metric = ? order by grain", [name])]
        dims: dict[str, list[str]] = {}
        for r in db(request).rows("select dimension, list(distinct dimension_value order by dimension_value) v "
                                  "from metric_values where metric = ? and dimension <> '' group by dimension",
                                  [name]):
            dims[r["dimension"]] = r["v"]
        return MetricDetail(**m, grains=grains, dimensions=dims)

    @app.get("/api/metrics/{name}/values", response_model=MetricValues, responses={404: {"model": Problem}},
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
        rows = db(request).rows(f"select dimension_value, period, value from metric_values where {' and '.join(where)} "
                                "order by dimension_value, period", params)
        if not rows:
            known = db(request).rows("select 1 from metric_values where metric = ? and dimension = ? limit 1",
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
        rows = db(request).rows("select dimension_value, sum(value) total from metric_values where metric = ? "
                                "and grain = ? and dimension = ? group by 1", [volume, grain, dimension])
        size = {r["dimension_value"]: r["total"] or 0 for r in rows}
        if not size:
            size = {k: sum(abs(p.value or 0) for p in v) for k, v in by.items()}
        return sorted(by, key=lambda k: -size.get(k, 0))[:8]

    @app.get("/api/sellers/changed", response_model=Page, tags=["sellers"])
    def changed_sellers(request: Request, limit: int = Query(20, ge=1, le=settings.max_page_size),
                        offset: int = Query(0, ge=0)) -> Page:
        base = ("from seller_history group by seller_id having count(*) > 1")
        total = db(request).rows(f"select count(*) n from (select seller_id {base})")[0]["n"]
        rows = db(request).rows(
            "select seller_id, count(*) versions, arg_max(seller_state, version) current_state, "
            f"arg_min(seller_state, version) first_state {base} order by versions desc, seller_id limit ? offset ?",
            [limit, offset])
        return Page(total=total, limit=limit, offset=offset, items=[ChangedSeller(**r) for r in rows])

    @app.get("/api/sellers/{seller_id}/history", response_model=SellerHistory, responses={404: {"model": Problem}},
             tags=["sellers"])
    def seller_history(request: Request,
                       seller_id: str = PathParam(pattern=r"^[0-9a-f]{32}$")) -> SellerHistory:
        s = db(request).rows("select order_count, revenue from sellers where seller_id = ?", [seller_id])
        if not s:
            raise HTTPException(404, f"seller '{seller_id}' not found")
        versions = db(request).rows("select seller_sk, version, seller_city, seller_state, valid_from, valid_to, "
                                    "is_current from seller_history where seller_id = ? order by version", [seller_id])
        return SellerHistory(seller_id=seller_id, order_count=s[0]["order_count"], revenue=float(s[0]["revenue"]),
                             versions=[SellerVersion(**v) for v in versions])

    @app.get("/api/funnel", response_model=list[FunnelRow], tags=["funnel"])
    def funnel(request: Request) -> list[FunnelRow]:
        return [FunnelRow(**r) for r in db(request).rows("select * from funnel_by_origin order by leads desc")]

    # The site is served from the root after the API routes, so /api/* and /docs always win and the page's
    # relative links (styles.css, fonts/, #metrics) work the same on the server and in a static preview.
    app.mount("/", StaticFiles(directory=STATIC, html=True), name="site")
    return app


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
app = create_app()
