# Changelog

All notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [2.0.0] - 2026-12-16

### Added
- dbt semantic layer (MetricFlow): 13 business metrics (simple, ratio, cumulative, month-over-month), validated in CI.
- `dim_date`: conformed date dimension and the semantic layer's time spine.
- Seller history: `snap_sellers` (dbt snapshot, timestamp strategy) and `dim_sellers_history` (type 2 SCD with
  surrogate keys); `fct_order_items` joins the seller version valid on the order date. The change feed is simulated.
- dbt unit tests (4), enforced model contracts (3 models), a `reconciles_to` generic test, `safe_divide` and
  `audit_columns` macros, exposures for every consumer.
- Serving database (`scripts/build_metric_store.py`) and a FastAPI service with typed responses, OpenAPI docs,
  pagination, validation, request ids, caching headers and 17 tests.
- Web app served by the API, five pages: an overview that opens with the finding (late deliveries and reviews) and
  headline figures with year-on-year change; a metrics explorer (period, breakdown, chart, table and the generated
  SQL); the seller version history on a timeline; the lead funnel by channel; and an about page. Bundled fonts and
  Chart.js (no CDN at run time), light and dark themes, keyboard focus and phone layouts. A snapshot mode runs the
  same site from a JSON file for static previews.
- Docker image (multi-stage, non-root, read-only file system, health check) and docker-compose.
- CI: sqlfluff and ruff, a full rebuild with history replay, semantic-layer validation, API tests and an image test.
  Deploy workflow to GitHub Container Registry and Hugging Face Spaces.
- Design document, architecture decision records, runbook, contributing guide, pull request and issue templates.

### Changed
- `fct_order_items` gains `seller_sk`, `seller_state_at_sale` and audit columns.
- Requirements split into `requirements.txt` (warehouse), `requirements-api.txt` (runtime) and
  `requirements-dev.txt` (development and CI), with pinned versions.

## [1.0.0] - 2026-10

### Added
- dbt project on DuckDB: 24 models in staging, intermediate and mart layers, 80 tests, an incremental orders table.
- Power BI dashboard, static web dashboard on GitHub Pages, dbt docs, lead-scoring model, CI.
