# Olist Analytics Engineering

[![CI](https://github.com/AshokReddy010/olist-analytics-engineering/actions/workflows/ci.yml/badge.svg)](https://github.com/AshokReddy010/olist-analytics-engineering/actions/workflows/ci.yml)
[![Deploy](https://github.com/AshokReddy010/olist-analytics-engineering/actions/workflows/deploy.yml/badge.svg)](https://github.com/AshokReddy010/olist-analytics-engineering/actions/workflows/deploy.yml)

An end-to-end analytics engineering project on the public Olist e-commerce and marketing-funnel datasets: raw CSV files
are modelled with dbt into a tested star schema in DuckDB, metrics are defined once in the dbt semantic layer
(MetricFlow), and a FastAPI service serves them to a five-page web app, a static dashboard and a Power BI report.

**▶ [Static dashboard](https://ashokreddy010.github.io/olist-analytics-engineering/)** ·
[dbt docs and lineage](https://ashokreddy010.github.io/olist-analytics-engineering/dbt-docs.html) ·
[Design document](docs/DESIGN.md) · [Runbook](docs/RUNBOOK.md)

| | |
|:--|:--|
| Warehouse | dbt Core 1.12 on DuckDB: 27 models in staging, intermediate and mart layers, a star schema with a date dimension |
| History | A dbt snapshot and a type 2 slowly changing dimension; sales join the seller version valid on the order date |
| Quality | 94 data tests, 4 unit tests, enforced model contracts, a custom reconciliation test, SQL and Python linting |
| Metrics | 13 business metrics in the dbt semantic layer (simple, ratio, cumulative and month-over-month) |
| Serving | FastAPI service with a typed OpenAPI contract, 17 API tests, a read-only DuckDB serving database |
| Delivery | GitHub Actions: lint, build and test, Docker image, publish to GitHub Container Registry, deploy to Hugging Face |

## Architecture

```mermaid
flowchart LR
    raw[10 Olist CSV files] --> stg[staging<br/>11 views]
    seed[seller change feed<br/>seed, simulated] --> stg
    stg --> snap[(snap_sellers<br/>dbt snapshot)]
    stg --> int[intermediate<br/>6 views]
    int --> marts[marts<br/>facts and dimensions]
    snap --> scd[dim_sellers_history<br/>SCD2]
    scd --> marts
    marts --> sem[semantic layer<br/>MetricFlow, 13 metrics]
    sem --> store[build_metric_store.py]
    marts --> store
    store --> serving[(serving DuckDB<br/>read-only)]
    serving --> api[FastAPI<br/>/api/...]
    api --> ui[Metrics explorer]
    marts --> web[Static dashboard]
    marts --> pbi[Power BI]
```

The warehouse and the API are deliberately separate. The pipeline writes one small read-only file; the API only ever
reads it, so it needs no dbt, no warehouse credentials and no MetricFlow at run time. See
[docs/DESIGN.md](docs/DESIGN.md) for the reasoning and the trade-offs, and [docs/adr](docs/adr) for each decision.

## What it answers

1. **Seller acquisition:** which marketing channels bring leads that actually sign as sellers, and how many of those go on to make a sale?
2. **Customer retention:** do customers come back after their first order?
3. **Lead scoring:** can the sales team tell, on the day a lead arrives, which leads are worth calling first?

## Findings

### Seller acquisition funnel

![Seller acquisition funnel dashboard](dashboard/funnel.png)

- 8,000 marketing leads became 842 signed sellers (10.5%), and 379 of those went on to make a sale.
- Paid search converts best of the named channels at 12.3%. Organic search brings the most leads (2,296) and closes at 11.8%.
- Social brings 17% of all leads but closes at 5.6%, about half the average. Email closes at 3.0%.
- Leads with an "unknown" origin close at 16.6%, the highest of all, so untracked sources are hiding some of the best leads. Fixing the tracking would be the first recommendation.
- The median signed lead takes 14 days from first contact to close.

### Customer retention

![Customer retention dashboard](dashboard/retention.png)

- Only 3.04% of customers ever placed a second order: 2,888 of 94,990.
- The few who return tend to do it early. Month 1 is usually the strongest column, peaking at 0.71% for the October 2017 cohort, and retention does not recover in later months.
- Sales in this marketplace depend almost entirely on new customers, not repeat ones.

### Lead scoring

A logistic regression predicts whether a lead will sign, using only what is known on the day of first contact (channel, landing page and weekday). It is trained on the first 6,000 leads and tested on the 2,000 most recent ones, so it is always judged on leads that came after the ones it learned from.

| Model | ROC AUC | Average precision | Close rate in top 10% of scores | Lift over average |
|:--|--:|--:|--:|--:|
| Channel close rate only (baseline) | 0.613 | 0.143 | 19.5% | 1.85x |
| Logistic regression | 0.690 | 0.190 | 23.0% | 2.18x |

- The average close rate in the test period is 10.5%. Calling only the 200 highest-scored leads would reach leads that close at 23.0%, about 46 sellers instead of 21.
- This is a modest model. A simple rule (rank leads by their channel's past close rate) already gives 1.85x, so the landing page and weekday add a real but limited improvement on top of the channel.
- With so few features it is a way to order a call list, not a replacement for sales judgement.

## Data quality checks that found something

The project has 80 dbt tests. Three are set to warn rather than fail, because they describe real problems in the source data that are worth reporting, not hiding:

| Check | Result |
|:--|:--|
| Every product category has an English translation | 2 categories are missing from the translation file (13 products). The model falls back to the Portuguese name. |
| Payments reconcile to order value | 249 of 98,665 orders (0.25%) differ by more than 1.00, a net difference of 2,870.39. |
| Days to close is not negative | 1 of 842 signed leads has a close date 2 days before its first contact date. |

## The data model

```
data/raw (10 CSV files) + seeds/seller_changes.csv
   └─ staging        11 views    rename, cast types, clean keys
       ├─ snapshots   snap_sellers   type 2 history of each seller's location
       └─ intermediate  6 views     sum order items and payments, latest review, join
           └─ marts       10 tables   facts, dimensions and reporting tables
```

| Mart | Grain | Notes |
|:--|:--|:--|
| `fct_orders` | one row per order | Incremental with a 3-day lookback; `on_schema_change: fail` |
| `fct_order_items` | one row per item sold | Point-in-time join to the seller version valid on the order date |
| `dim_customers` | one row per person | Enforced contract; cohort month, lifetime value, repeat flag |
| `dim_sellers_history` | one row per seller version | SCD2 with surrogate key, `valid_from` / `valid_to`, `is_current` |
| `dim_date` | one row per day, 2016 to 2019 | Conformed date dimension and the semantic layer's time spine |
| `dim_products`, `dim_sellers` | one row per product / seller | |
| `fct_lead_funnel` | one row per marketing lead | Lead, signed seller, first sale |
| `mart_funnel_by_origin` | one row per channel | Enforced contract; feeds the API and Power BI |
| `mart_cohort_retention` | cohort month by months since | |

### Slowly changing dimension (SCD2)

The public files are a single snapshot, so the project adds a **simulated, clearly labelled** change feed
(`scripts/simulate_seller_changes.py`): 3% of sellers relocate in each of two dated batches. `scripts/replay_history.sh`
snapshots the seller table after each batch, the way a nightly `dbt snapshot` would in production. The result:

- 3,095 sellers, 184 later versions; `valid_from` / `valid_to` ranges are tested to never overlap or leave gaps.
- Every one of the 112,650 sales joins exactly one seller version.
- **868 sales** would be reported in the wrong state if they were joined to the seller's current location instead
  of the location on the order date. That is the error SCD2 prevents.

### Tests

| Kind | Count | Examples |
|:--|--:|:--|
| Data tests | 94 | keys, relationships, accepted values and ranges, SCD2 ranges with no overlaps or gaps |
| Reconciliation (of the 94) | 3 | item prices reconcile to source; items plus freight reconcile to order value per month (custom generic test `reconciles_to`) |
| Unit tests | 4 | funnel flags, the repeat-customer rule, SCD2 validity, the incremental 3-day lookback |
| Contracts | 3 models | `dim_customers`, `mart_funnel_by_origin`, `dim_date`: names and types enforced at build time |
| API tests | 17 | status codes, response shapes, filtering, validation, caching headers, and checks against the real build |

Three tests are set to warn rather than fail, because they describe real problems in the source data that are worth
reporting, not hiding:

| Check | Result |
|:--|:--|
| Every product category has an English translation | 2 categories are missing from the translation file (13 products). The model falls back to the Portuguese name. |
| Payments reconcile to order value | 249 of 98,665 orders (0.25%) differ by more than 1.00, a net difference of 2,870.39. |
| Days to close is not negative | 1 of 842 signed leads has a close date 2 days before its first contact date. |

## Semantic layer and API

Metrics live in `models/semantic/` and are validated against the warehouse by `mf validate-configs` in CI:

| Metric | Type | Definition |
|:--|:--|:--|
| `revenue` | simple | items plus freight on orders that were not cancelled |
| `orders`, `customers_ordering` | simple | valid orders; distinct people ordering |
| `average_order_value` | ratio | revenue / orders |
| `late_delivery_rate` | ratio | late deliveries / delivered orders |
| `average_review_score` | ratio | review score total / reviewed orders |
| `cumulative_revenue` | cumulative | running total of revenue |
| `revenue_growth_mom` | derived | revenue against the same metric one month earlier |
| `leads`, `closed_leads` | simple | marketing leads; leads that signed as sellers |
| `lead_close_rate`, `seller_activation_rate` | ratio | signed / leads; sold at least once / signed |
| `average_days_to_close` | ratio | days from first contact to signing |

`scripts/build_metric_store.py` asks MetricFlow for every metric by month, quarter and year, with and without each
breakdown, and stores the answers (10,035 values) and the SQL MetricFlow generates in `serving/olist_serving.duckdb`.

| Endpoint | Returns |
|:--|:--|
| `GET /api/health` | build time and counts |
| `GET /api/metrics` | every metric with its label, description and type |
| `GET /api/metrics/{name}` | one metric, its allowed grains and breakdowns, and its generated SQL |
| `GET /api/metrics/{name}/values?grain=&dimension=&values=&start=&end=` | time series, optionally broken down |
| `GET /api/sellers/changed?limit=&offset=` | sellers with more than one version (paginated) |
| `GET /api/sellers/{seller_id}/history` | every version of one seller |
| `GET /api/funnel` | the funnel by channel |

The web app (`api/static/`) is served by the same service: an overview of the delivery and review finding with
headline figures, the metrics explorer with the SQL behind each number, the seller history timeline, the lead funnel
and an about page. Interactive OpenAPI documentation is served at `/docs`. Responses carry `x-request-id`, `server-timing` and
`cache-control` headers; the database is opened read-only; the container runs as a non-root user with a read-only
file system.

## Run it yourself

Needs Python 3.10 or newer (3.12 recommended).

```bash
git clone https://github.com/AshokReddy010/olist-analytics-engineering.git
cd olist-analytics-engineering
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
dbt deps
./scripts/replay_history.sh                             # Windows: scripts\replay_history.cmd
python scripts/build_metric_store.py
uvicorn api.main:app --reload                           # http://localhost:8000
```

Or run the production image: `docker compose up --build`, then open http://localhost:7860.

Common tasks are in the `Makefile` (`make build`, `make test`, `make lint`, `make api`). Run a metric yourself:

```bash
mf query --metrics revenue,average_order_value --group-by metric_time__quarter,order__customer_state
```

Optional: `python scripts/lead_scoring.py` (writes `analysis/`) and `python scripts/export_marts.py` (CSV files for
Power BI in `exports/`).

## Repository layout

| Path | What it holds |
|:--|:--|
| `models/` | staging, intermediate, marts, the semantic layer and unit tests |
| `snapshots/`, `seeds/`, `macros/`, `tests/` | dbt snapshot, the simulated change feed, macros and a custom generic test, singular tests |
| `api/` | FastAPI service, response schemas, the explorer page and the API tests |
| `scripts/` | history replay, serving-database build, exports and lead scoring |
| `docs/` | design document, architecture decision records, runbook |
| `dashboard/`, `site/` | Power BI file; the static dashboard and dbt docs published on GitHub Pages |
| `.github/` | CI and deploy workflows, pull request and issue templates, code owners |

## Tools

dbt Core, dbt-duckdb, DuckDB, dbt_utils, MetricFlow (dbt semantic layer), SQL, Python (pandas, scikit-learn),
FastAPI, Pydantic, Chart.js, Docker, GitHub Actions, GitHub Container Registry, sqlfluff, ruff, pytest, Power BI (DAX).

## Data

[Brazilian E-Commerce Public Dataset by Olist](https://www.kaggle.com/datasets/olistbr/brazilian-ecommerce) and
[Marketing Funnel by Olist](https://www.kaggle.com/datasets/olistbr/marketing-funnel-olist), both from Kaggle. Orders
run from 2016 to 2018; marketing leads from June 2017 to May 2018. The seller relocations in `seeds/` are simulated.

## Author

Ashok Reddy Bhimavarapu · [LinkedIn](https://www.linkedin.com/in/ashokreddy1) · [GitHub](https://github.com/AshokReddy010)
