# Design document: Olist analytics platform v3

Author: Ashok Reddy Bhimavarapu · Status: implemented in v2.0.0 · Last updated: December 2026

## 1. Problem

Version 1 answered three business questions (seller acquisition, customer retention, lead scoring) with a tested dbt
project and two dashboards. It had four gaps a real analytics team would hit within months:

1. **Metric drift.** "Revenue" was computed separately in the web export, in Power BI (DAX) and in ad-hoc SQL. Three
   definitions can, and eventually do, disagree.
2. **No history.** Sellers were joined at their current location, so moving a seller rewrites every past report.
3. **No serving layer.** Every consumer read the warehouse file directly; nothing could serve an application.
4. **Logic tested only through data.** Data tests catch bad rows but not a wrong rule; a refactor could change a
   flag's meaning and every test would still pass.

## 2. Goals and non-goals

Goals: one definition per metric used by every consumer; correct point-in-time reporting for sellers; an API with a
typed contract; tests of the transformation logic itself; a pipeline that rebuilds from zero in CI on every change.

Non-goals: real-time data (the source is a static extract), user accounts (the data is public), and a hosted
warehouse (DuckDB keeps the project runnable by anyone at zero cost; see ADR 0001).

## 3. Design

### 3.1 Layers

| Layer | Materialisation | Rule |
|:--|:--|:--|
| staging | views | one model per source table; rename, cast, clean keys; no joins |
| snapshots | table (SCD2) | history of slowly changing source tables |
| intermediate | views | reusable joins and aggregations; not exposed to consumers |
| marts | tables | facts and dimensions at a declared grain; the only layer consumers read |
| semantic | MetricFlow YAML | metric definitions over the marts |
| serving | DuckDB file | pre-computed metric results and the tables the API serves |

### 3.2 Metrics: semantic layer plus a serving database

Metrics are defined once in `models/semantic/`. Two ways to serve them were considered:

| Option | For | Against |
|:--|:--|:--|
| Query MetricFlow on every API request | any combination of metric, grain and breakdown | the API container needs dbt, the project, the warehouse and MetricFlow; first-query latency is seconds |
| **Pre-compute a fixed set of combinations into a serving database** (chosen) | the API is a few MB, starts in under a second, is read-only and has no warehouse access | only the combinations listed in `scripts/build_metric_store.py` are available |

The fixed set (13 metrics × 3 grains × up to 3 breakdowns, 10,035 values) covers every view the explorer offers.
Adding a combination is a one-line change. The generated SQL is stored next to each metric, so the explorer shows
exactly how each number is computed. See ADR 0002.

### 3.3 Seller history (SCD2)

`snap_sellers` uses dbt's **timestamp** strategy on `updated_at` (the date a change took effect), so validity follows
the business date, not the date the snapshot happened to run. `dim_sellers_history` adds a surrogate key
(`seller_sk`), sets the first version's `valid_from` to 1900 so older sales still join, and flags the current version.
`fct_order_items` joins on `seller_id` and `valid_from <= purchased_at < valid_to`.

Because the public data has no history, the change feed is simulated (3% of sellers per batch, two batches, seeded
and committed as `seeds/seller_changes.csv`). This is stated everywhere the data appears. See ADR 0003.

### 3.4 Quality strategy

| Risk | Control |
|:--|:--|
| a join silently drops or duplicates money | `equal_rowcount` tests and the `reconciles_to` generic test (totals per month) |
| a rule changes meaning during a refactor | dbt unit tests on the funnel, repeat-customer, SCD2 and incremental logic |
| a column is renamed or retyped under a consumer | enforced contracts on the marts the API and Power BI read; `on_schema_change: fail` |
| overlapping or missing history | `mutually_exclusive_ranges` (no overlaps, no gaps) per seller |
| a metric definition stops matching the warehouse | `mf validate-configs` in CI |
| the API's public shape changes | Pydantic response models and 17 contract tests |
| style drift | sqlfluff (dbt templater) and ruff in CI and pre-commit |

### 3.5 Operations

CI rebuilds everything from zero on every push and pull request, runs the incremental model a
second time, validates the semantic layer, builds the serving database, runs the API tests and builds the Docker
image. A merge to main publishes the image to GitHub Container Registry and deploys it. See
[RUNBOOK.md](RUNBOOK.md).

### 3.6 The app (v3)
The v3 app turns the serving database into a product for people running the marketplace. The API is split into one
router per area, all sharing one filter dependency, and the app's TypeScript types are generated from the API's
OpenAPI spec so the two cannot drift silently (ADR 0004). Everything the app shows is either a semantic-layer metric
or a query over the marts copied into the serving database; models (lead scoring, forecast, the delivery-to-review
curve) are fitted at build time, so the API only reads. Integration tests reconcile the app's revenue and orders with
the semantic layer, and Playwright checks every page and the main flows, including accessibility.

### 3.7 Review search (v3.3)
Customer comments are the one source that says why a review is bad, so they get a governed path to retrieval: one
dbt model (`rag_review_passages`) is the only text that may be indexed, with personal data redacted by a single macro
and a test that fails the build if any remains. The build turns it into a BM25 index and an LSA index stored as plain
tables in the serving database, so the API still only reads one file. Four ranking methods were measured on
questions judged by the orders' facts, and the best (BM25) is the default; CI holds it to a floor (ADR 0008,
[review_search.md](review_search.md)).

## 4. Risks and limits

- The serving database is a point-in-time copy; it is only as fresh as the last build. Here the source is static, so
  this costs nothing; with live data the build would run on a schedule.
- DuckDB is single-writer. That fits a batch pipeline and a read-only API; a multi-writer workload would move the
  warehouse to a server database (the dbt models would not change, only the adapter).
- The seller history is simulated; conclusions are never drawn from it.
- Review search redacts numbers, links, emails, tax ids and phones but not people's names typed into comments.

## 5. Future work

- Slim CI: build only the models a pull request changed (`state:modified+`) against the main branch's manifest.
- Power BI over the semantic layer instead of its own DAX measures, so the report uses the same definitions.
- Source freshness checks and alerting once the source updates on a schedule.
- Name redaction for review text, and a multilingual embedding model compared on the same search questions once it
  can be hosted.
