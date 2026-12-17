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
| `PORT` | `7860` (image only) | port the server listens on |

## Deploy

Every push to `main` that passes CI runs `.github/workflows/deploy.yml`:

1. builds the image (the build stage runs the whole pipeline) and pushes it to
   `ghcr.io/ashokreddy010/olist-metrics-api:<short sha>` and `:latest`;
2. if configured, updates the Hugging Face Space to that exact tag, which restarts the live demo.

One-time setup for the live demo:

1. After the first successful deploy run, open the package on GitHub (profile → Packages → olist-metrics-api →
   Package settings) and set its visibility to **Public**, so Hugging Face can pull it.
2. Create a free Hugging Face account and a new **Space** with the **Docker** SDK (blank template).
3. Create a Hugging Face access token with **write** permission.
4. In this GitHub repository: Settings → Secrets and variables → Actions → add the secret `HF_TOKEN` (the token) and
   the variable `HF_SPACE` (`<hf-username>/<space-name>`).
5. Re-run the Deploy workflow (Actions → Deploy → Run workflow).

Roll back: re-run the Deploy workflow from an earlier commit, or edit the Space's `Dockerfile` to an earlier tag.

## Troubleshooting

| Symptom | Cause | Fix |
|:--|:--|:--|
| unit test `orders_incremental...` fails with "relation doesn't exist" on a new database | dbt reads the incremental model's table to unit-test it | build data first: `dbt build --exclude "test_type:unit"` then `dbt test --select "test_type:unit"` (the replay script does this) |
| `seller_sk` not-null test fails | the snapshot was not built, or was built after the marts | run `./scripts/replay_history.sh` |
| the API exits with "serving database not found" | `build_metric_store.py` has not run | run it, or set `OLIST_SERVING_DB` |
| the API exits with "missing tables" | the serving file is from an older build | rebuild it with `build_metric_store.py` |
| "IO Error: Could not set lock on file" | another process holds `olist.duckdb` for writing (e.g. an open DBeaver session) | close it; the API itself only opens the serving file, read-only |
| a new metric is not in the API | it is not listed in `PLAN` in `scripts/build_metric_store.py` | add it there and rebuild |
