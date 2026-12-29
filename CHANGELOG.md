# Changelog

All notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Slim CI: pull requests also build only the dbt models they change and their dependants (`state:modified+`),
  against main's manifest and a copy of main's warehouse, which every main build keeps for 30 days.

## [3.3.0] - 2026-12-29

### Added
- Review search: `GET /api/reviews/ask` and an "Ask the reviews" panel on the Reviews page. Answers a question with
  the most relevant customer comments, each citing its order, and summarises the top 50 (average score, share of
  1 and 2 star reviews, share delivered late, top categories and states).
- `rag_review_passages`, a governed corpus for retrieval: one passage per review, personal data (links, emails, tax
  ids, phones, long numbers) redacted by one macro, an enforced contract, and a test that fails the build if any
  remains. 41,438 retrievable passages.
- A BM25 index and an LSA index built into the serving database, with a shared Portuguese tokenizer (Snowball
  stemming, negations kept).
- A search evaluation on 22 questions judged by the orders' facts: BM25 75% precision at 10, hybrid 66%, LSA 52%,
  the original phrase search 28%. CI fails if the default falls below 65%, 3× the base rate or the original search.
- Review search in the load test; 9 API tests and 1 end-to-end test; ADR 0008 and `docs/review_search.md`.

## [3.2.0] - 2026-12-23

### Added
- A load test of the API (`scripts/load_test.py`) that CI runs on every change: the app's request mix from
  concurrent clients, failing on any error or a p95 over budget.
- A 90% line-coverage floor on the API and reporting code in CI (98% today).
- Decision records for lead scoring, the forecast and source-data warnings (ADRs 0005 to 0007), and an index.
- Dependency audits (pip-audit, npm audit), CodeQL and Dependabot; a security policy.
- README: a walkthrough of the app and the headline findings first.

### Changed
- dbt-core 1.12.8, dbt-duckdb 1.11.1, numpy 2.2.6, ruff 0.17.8; web patch updates; Node 26 build image.

### Fixed
- The API and app reported version 3.0.0 after the 3.1.0 release; both now carry the release version.

## [3.1.0] - 2026-12-17

### Added
- Live demo on Render's free tier, redeployed by the deploy workflow on every merge to `main`.
- 16 Playwright tests that exercise every control on every page; an API test that runs every state, category and
  payment value on every filtered endpoint.
- README: live links, a screenshot tour, and a testing and quality-gates section.

### Fixed
- The "Needs attention" seller alert now counts only the sellers behind the filtered orders.
- The overview says when no orders match, and its description names the payment filter.
- A reversed date range is rejected by the API with a clear message; the app's date pickers cannot be set backwards,
  and links with reversed dates or a lower-case state are read as meant.

## [3.0.0] - 2026-12-17

### Added
- **Olist Marketplace Intelligence**, a React and TypeScript app (`web/`) replacing the v2 static site, with 13
  pages: overview with computed alerts; sales by any grain and split with period comparison; order search with a
  delivery-timeline drawer; delivery by state on a Brazil tile map, a seller-to-customer route matrix, promise
  accuracy and days per stage; a seller scorecard against marketplace standards with detail, SCD2 history and
  compare; customer RFM segments, cohort retention and customer detail; categories and products; review analysis with
  Portuguese comment search; the seller-acquisition funnel with live lead scoring; a revenue forecast with a back-test
  and a delivery what-if; the metrics catalog with generated SQL; and dbt test results with lineage.
- Global filters kept in the URL, Ctrl+K search, CSV export, light and dark themes, phone layouts.
- New marts: `fct_reviews`, `mart_seller_scorecard`, `mart_customer_rfm`, `int_order_item_shipping`; delivery stage
  durations in `int_orders_enriched`; seller standards as project variables.
- Serving tables for the app, a lead-scoring model with a time-based test split, a damped Holt forecast with a
  hold-out error, the delivery-to-review curve, and dbt test results, catalog and lineage read from the artifacts.
- API: 13 routers and 40 endpoints behind one filter dependency, including `POST /api/lead-score` and
  `GET /api/whatif/delivery`; 19 integration tests against the real build.
- TypeScript types generated from the OpenAPI spec, with a CI check that they match the API.
- Tests: Vitest unit tests, 32 Playwright end-to-end tests with axe accessibility checks on desktop and phone.
- CI jobs for the app and for end-to-end tests; a Node build stage in the Dockerfile.
- ADR 0004 on the app's architecture.

### Changed
- The overview KPIs report when the previous period has too few orders for a fair comparison instead of showing
  changes of thousands of percent.
- Split time series include an "other" group so stacks add up to the total.

### Changed (deployment)
- The live demo moves from Hugging Face Spaces (Docker Spaces now need a paid plan) to a free Render web service:
  the deploy workflow calls a Render deploy hook; the image runs one worker by default (`WEB_CONCURRENCY`), about
  220 MB at peak, within the free 512 MB.

### Removed
- The v2 static site in `api/static/`.
- The Hugging Face Space files (`deploy/huggingface-space/`).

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
