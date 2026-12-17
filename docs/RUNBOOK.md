# Runbook

How to build, run, deploy and fix the Olist analytics platform.

## Build from zero

```bash
pip install -r requirements-dev.txt
dbt deps
./scripts/replay_history.sh          # seed, replay the seller snapshots, build, test (Windows: scripts\replay_history.cmd)
mf validate-configs                  # the semantic layer matches the warehouse
python scripts/build_metric_store.py # writes serving/olist_serving.duckdb (about 75 seconds)
```

Expected: `dbt build` reports `PASS=120 WARN=3 ERROR=0` (the 3 warnings are known source-data issues listed in the
README), and the unit tests `PASS=4`.

## Run the API

| How | Command | URL |
|:--|:--|:--|
| development | `uvicorn api.main:app --reload` | http://localhost:8000 |
| production image | `docker compose up --build` | http://localhost:7860 |

Configuration (environment variables):

| Variable | Default | Meaning |
|:--|:--|:--|
| `OLIST_SERVING_DB` | `serving/olist_serving.duckdb` | serving database to open (read-only) |
| `OLIST_CORS_ORIGINS` | `*` | comma-separated origins allowed to call the API from a browser |
| `OLIST_CACHE_SECONDS` | `300` | `cache-control: max-age` on successful API responses |
| `PORT` | `7860` (image only) | port the server listens on (Render sets it) |
| `WEB_CONCURRENCY` | `1` (image only) | number of server processes; one fits a 512 MB instance |

## Deploy

Live demo: https://olist-analytics-engineering.onrender.com (Render free web service, Oregon).

Every push to `main` that passes CI runs `.github/workflows/deploy.yml`:

1. builds the image (the build stage runs the whole pipeline) and pushes it to
   `ghcr.io/ashokreddy010/olist-metrics-api:<short sha>` and `:latest`;
2. if configured, calls the Render deploy hook, and Render pulls `:latest` and restarts the live demo.

One-time setup for the live demo (free; Render's free web service sleeps after 15 minutes without visitors and takes
about a minute to wake):

1. The package `ghcr.io/ashokreddy010/olist-metrics-api` must be **Public** (profile → Packages → Package
   settings); it is public by default here because the repository is.
2. On render.com: New → Web Service → **Existing image**, image URL
   `ghcr.io/ashokreddy010/olist-metrics-api:latest`, instance type **Free**, health check path `/api/health`.
   Render sets `PORT` itself and the image reads it. Leave `WEB_CONCURRENCY` unset (one worker fits in 512 MB).
3. In the service's Settings, copy the **Deploy Hook** URL and add it to this GitHub repository as the secret
   `RENDER_DEPLOY_HOOK` (Settings → Secrets and variables → Actions). Treat it like a password.
4. Run the Deploy workflow (Actions → Deploy → Run workflow), or push to `main`.

Roll back: in Render, Manual Deploy → pick an earlier image tag (`ghcr.io/ashokreddy010/olist-metrics-api:<sha>`).

Hugging Face is no longer used: Docker Spaces need a paid plan since 2026.

## Troubleshooting

| Symptom | Cause | Fix |
|:--|:--|:--|
| unit test `orders_incremental...` fails with "relation doesn't exist" on a new database | dbt reads the incremental model's table to unit-test it | build data first: `dbt build --exclude "test_type:unit"` then `dbt test --select "test_type:unit"` (the replay script does this) |
| `seller_sk` not-null test fails | the snapshot was not built, or was built after the marts | run `./scripts/replay_history.sh` |
| the API exits with "serving database not found" | `build_metric_store.py` has not run | run it, or set `OLIST_SERVING_DB` |
| the API exits with "missing tables" | the serving file is from an older build | rebuild it with `build_metric_store.py` |
| "IO Error: Could not set lock on file" | another process holds `olist.duckdb` for writing (e.g. an open DBeaver session) | close it; the API itself only opens the serving file, read-only |
| a new metric is not in the API | it is not listed in `PLAN` in `scripts/build_metric_store.py` | add it there and rebuild |
