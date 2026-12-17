# syntax=docker/dockerfile:1.7
# Two stages: `build` runs the whole pipeline (dbt seed/snapshot/build, unit tests, semantic layer) and produces
# the read-only serving database; `runtime` is a slim image with only the API, its static files and that database.

FROM python:3.12-slim AS build
WORKDIR /app
ENV PIP_NO_CACHE_DIR=1 DBT_SEND_ANONYMOUS_USAGE_STATS=False PYTHONDONTWRITEBYTECODE=1
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
COPY requirements.txt requirements-api.txt requirements-dev.txt ./
RUN pip install -r requirements-dev.txt
COPY . .
RUN dbt deps \
 && ./scripts/replay_history.sh \
 && python scripts/build_metric_store.py

FROM python:3.12-slim AS runtime
WORKDIR /app
ENV PIP_NO_CACHE_DIR=1 PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    OLIST_SERVING_DB=/app/serving/olist_serving.duckdb PORT=7860
COPY requirements-api.txt ./
RUN pip install -r requirements-api.txt && useradd --create-home --uid 1000 app
COPY --chown=app:app api ./api
COPY --from=build --chown=app:app /app/serving/olist_serving.duckdb ./serving/olist_serving.duckdb
USER app
EXPOSE 7860
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD python -c "import urllib.request,os; urllib.request.urlopen(f'http://127.0.0.1:{os.environ[\"PORT\"]}/api/health', timeout=2)"
CMD ["sh", "-c", "uvicorn api.main:app --host 0.0.0.0 --port ${PORT} --workers 2 --proxy-headers"]
