# syntax=docker/dockerfile:1.7
# Three stages: `web` builds the React app; `build` runs the whole pipeline (dbt seed/snapshot/build, unit tests,
# semantic layer) and produces the read-only serving database; `runtime` is a slim image with only the API, the
# built app and that database.

FROM node:26-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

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
    OLIST_SERVING_DB=/app/serving/olist_serving.duckdb OLIST_STATIC_DIR=/app/web PORT=7860
COPY requirements-api.txt ./
RUN pip install -r requirements-api.txt && useradd --create-home --uid 1000 app
COPY --chown=app:app api ./api
COPY --from=build --chown=app:app /app/serving/olist_serving.duckdb ./serving/olist_serving.duckdb
COPY --from=web --chown=app:app /web/dist ./web
USER app
EXPOSE 7860
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD python -c "import urllib.request,os; urllib.request.urlopen(f'http://127.0.0.1:{os.environ[\"PORT\"]}/api/health', timeout=2)"
# One worker by default: about 220 MB at peak, so it fits a 512 MB free instance. Raise WEB_CONCURRENCY on bigger hosts.
CMD ["sh", "-c", "uvicorn api.main:app --host 0.0.0.0 --port ${PORT} --workers ${WEB_CONCURRENCY:-1} --proxy-headers"]
