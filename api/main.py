"""FastAPI application: the Olist Marketplace Intelligence API and the web app.

Run locally:  uvicorn api.main:app --reload
Docs:         http://localhost:8000/docs  (OpenAPI, generated from the response models)
"""
from __future__ import annotations

import logging
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from . import __version__
from .db import ServingDB
from .routers import (
    customers,
    delivery,
    forecast,
    funnel,
    metrics,
    orders,
    overview,
    products,
    quality,
    reviews,
    sales,
    search,
    sellers,
)
from .schemas import Health
from .settings import Settings

log = logging.getLogger("olist.api")
STATIC = Path(__file__).parent / "static"
ROUTERS = (overview, sales, orders, customers, products, sellers, delivery, reviews, funnel, forecast, metrics,
           quality, search)
TAGS = [
    {"name": "overview", "description": "Headline figures, the monthly trend and alerts."},
    {"name": "sales", "description": "Revenue and orders over time, broken down and compared."},
    {"name": "orders", "description": "Search the orders and open one in full."},
    {"name": "customers", "description": "RFM segments, cohorts, new against returning, customer history."},
    {"name": "products", "description": "Categories and products."},
    {"name": "sellers", "description": "Scorecard against marketplace standards, detail, comparison, history."},
    {"name": "delivery", "description": "Delivery by state, routes, promise accuracy and stages."},
    {"name": "reviews", "description": "Review scores, the link to delays, and comment search."},
    {"name": "funnel", "description": "Seller acquisition funnel and the live lead-scoring model."},
    {"name": "forecast", "description": "Revenue forecast and the delivery what-if simulator."},
    {"name": "metrics", "description": "Semantic-layer metrics and their generated SQL."},
    {"name": "quality", "description": "dbt test results, the model catalog and lineage."},
    {"name": "search", "description": "Global search."},
    {"name": "service", "description": "Health."},
]


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.db = ServingDB(settings.serving_db)
        log.info("serving database opened: %s", settings.serving_db)
        yield
        app.state.db.close()

    app = FastAPI(
        title="Olist Marketplace Intelligence API",
        version=__version__,
        description=("Operational and analytical API over the Olist marketplace data: orders, customers, products, "
                     "sellers, delivery, reviews, the acquisition funnel with a live lead-scoring model, forecasts, "
                     "and metrics defined once in the dbt semantic layer. List endpoints take the global filters "
                     "start, end, state, category and payment_type. "
                     "Source: github.com/AshokReddy010/olist-analytics-engineering"),
        openapi_tags=TAGS,
        lifespan=lifespan,
    )
    app.add_middleware(GZipMiddleware, minimum_size=1000)
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins), allow_methods=["GET", "POST"],
                       allow_headers=["*"])

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
        start = time.perf_counter()
        response: Response = await call_next(request)
        ms = (time.perf_counter() - start) * 1000
        response.headers["x-request-id"] = rid
        response.headers["server-timing"] = f"app;dur={ms:.1f}"
        if request.method == "GET" and request.url.path.startswith("/api/") and response.status_code == 200:
            response.headers["cache-control"] = f"public, max-age={settings.cache_seconds}"
        log.info("%s %s %s %.1fms rid=%s", request.method, request.url.path, response.status_code, ms, rid)
        return response

    @app.get("/api/health", response_model=Health, tags=["service"])
    def health(request: Request) -> Health:
        info = request.app.state.db.rows("select * from build_info")[0]
        return Health(status="ok", version=__version__, built_at=info["built_at"], metrics=info["metrics"],
                      metric_values=info["metric_values"])

    for module in ROUTERS:
        app.include_router(module.router)

    # The site is served from the root after the API routes, so /api/* and /docs always win and the page's
    # relative links work the same on the server and in a static preview.
    if STATIC.exists():
        app.mount("/", StaticFiles(directory=STATIC, html=True), name="site")
    return app


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
app = create_app()
