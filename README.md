# Olist Analytics Engineering

[![CI](https://github.com/AshokReddy010/olist-analytics-engineering/actions/workflows/ci.yml/badge.svg)](https://github.com/AshokReddy010/olist-analytics-engineering/actions/workflows/ci.yml)
[![Deploy](https://github.com/AshokReddy010/olist-analytics-engineering/actions/workflows/deploy.yml/badge.svg)](https://github.com/AshokReddy010/olist-analytics-engineering/actions/workflows/deploy.yml)

An end-to-end analytics engineering project on the public Olist e-commerce and marketing-funnel datasets: raw CSV files
are modelled with dbt into a tested star schema in DuckDB, metrics are defined once in the dbt semantic layer
(MetricFlow), and a FastAPI service serves them to **Olist Marketplace Intelligence**, a 13-page React and TypeScript
app for running the marketplace: sales, orders, delivery, sellers, customers, products, reviews, seller acquisition
with a live lead-scoring model, a forecast and what-if, the metrics catalog and the data-quality results. A static
dashboard and a Power BI report read the same marts.

**▶ [Live app](https://olist-analytics-engineering.onrender.com)** ·
[API docs](https://olist-analytics-engineering.onrender.com/docs) ·
[Static dashboard](https://ashokreddy010.github.io/olist-analytics-engineering/) ·
[dbt docs and lineage](https://ashokreddy010.github.io/olist-analytics-engineering/dbt-docs.html) ·
[Design document](docs/DESIGN.md) · [Runbook](docs/RUNBOOK.md)

> The live app runs on Render's free tier: after 15 minutes without visitors the first page load takes about a
> minute while the server wakes up.

![A 30-second walk through Olist Marketplace Intelligence: the overview and a state filter, one order's delivery timeline, reviews, live lead scoring, the delivery what-if and the data-quality page](docs/images/walkthrough.gif)

| | |
|:--|:--|
| Warehouse | dbt Core 1.12 on DuckDB: 32 models in staging, intermediate and mart layers, a star schema with a date dimension |
| History | A dbt snapshot and a type 2 slowly changing dimension; sales join the seller version valid on the order date |
| Quality | 121 data tests, 4 unit tests, enforced model contracts, a custom reconciliation test, SQL, Python and TypeScript linting |
| Metrics | 13 business metrics in the dbt semantic layer (simple, ratio, cumulative and month-over-month) |
| Serving | FastAPI with 41 typed endpoints in 13 routers and shared global filters, 47 API tests, a read-only DuckDB serving database |
| App | React 19, strict TypeScript with types generated from the OpenAPI spec, TanStack Query and Table, ECharts; 49 Playwright end-to-end and axe accessibility tests |
| Search | Review search over a governed corpus: 41,438 customer comments with personal data redacted and tested, ranked by BM25 over stemmed Portuguese, each answer citing its orders; measured against the original search in CI |
| Reporting | A monthly business review built from the marts by CI: an Excel model (live formulas, a month drop-down, native charts) and an eight-slide PowerPoint deck whose headlines are computed, published to a release |
| Delivery | GitHub Actions: lint, build and test, end-to-end tests, Docker image, publish to GitHub Container Registry, deploy to Render on every merge |

## What it found

- **Late delivery is what drives bad reviews.** A late order is reviewed 1.93 stars lower than an on-time order from
  the same seller (95% interval 1.88 to 1.99), and the late share explains 84% of the month-to-month movement in the
  average review. [The study](analysis/delivery_reviews/study.md)
- **Almost every sale comes from a new customer.** Only 3.04% of customers ever placed a second order.
- **Untracked leads are some of the best.** Leads with an unknown origin sign at 16.6% against a 10.5% average, so
  fixing the tracking comes before any channel budget decision.
- **A call list that doubles the hit rate.** The lead-scoring model's top 10% of leads signed at 23.0%, 2.18 times the
  average (ROC AUC 0.69 on the 2,000 most recent leads), using only what is known on the day a lead arrives.
- **Customers say what went wrong, and search can now find it.** Asked "o produto não chegou" (the product never
  arrived), the top 50 reviews average 1.3 stars, and 81% of those with a delivery date arrived late. Ranked search
  puts a relevant review in 75% of its first 10 results, against 28% for the original phrase search, which found
  nothing for 8 of 22 test questions. [Review search](docs/review_search.md)
- **The source data has real defects, reported rather than hidden.** 249 orders whose payments do not match their
  value, two untranslated categories and one lead that closed before it was first contacted.

Details and methods are in [Findings](#findings).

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
    serving --> api[FastAPI<br/>41 endpoints]
    api --> ui[React app<br/>13 pages]
    ui --> render[Render<br/>live demo]
    marts --> web[Static dashboard]
    marts --> pbi[Power BI]
```

The warehouse and the API are deliberately separate. The pipeline writes one small read-only file; the API only ever
reads it, so it needs no dbt, no warehouse credentials and no MetricFlow at run time. See
[docs/DESIGN.md](docs/DESIGN.md) for the reasoning and the trade-offs, and [docs/adr](docs/adr) for each decision.

## A tour of the app

| | |
|:--|:--|
| ![Delivery](docs/images/delivery.png) | ![Order detail](docs/images/order-detail.png) |
| **Delivery** (dark theme): days to deliver by state on a Brazil tile map (click a state to filter every page) and a seller-to-customer route matrix. | **Order detail**: the delivery timeline against the promised date, the items and their sellers, and the customer's review. |
| ![Sellers](docs/images/sellers.png) | ![Customers](docs/images/customers.png) |
| **Seller scorecard**: every seller against four marketplace standards, with drill-down, side-by-side compare and the SCD2 profile history. | **Customers**: RFM segments with a recommended action each, cohort retention, and new against returning buyers. |
| ![Lead scoring](docs/images/lead-scoring.png) | ![Forecast](docs/images/forecast.png) |
| **Seller acquisition**: the funnel by channel and a lead-scoring model served live, with its lift on leads it never saw. | **Forecast and what-if**: a damped-trend revenue forecast with its back-tested error, and a slider for faster or slower delivery. |
| ![Metrics catalog](docs/images/metrics-catalog.png) | ![Data quality](docs/images/data-quality.png) |
| **Metrics catalog**: each semantic-layer metric with its definition, values at any grain and split, and the SQL MetricFlow generated. | **Data quality**: the results of the dbt build behind the data, the model catalog and an interactive lineage graph. |

Every page responds to the same global filters (period, customer state, product category, payment type), which live
in the URL so any view can be shared. Ctrl+K searches orders, sellers, customers, products, categories, states and
metrics. The app works on phones too:

<img src="docs/images/phone.png" alt="The delivery page on a phone" width="260">

## Monthly business review: Excel and PowerPoint

Not everyone opens a web app. For the monthly meeting, CI turns the same marts into the two files finance and
operations actually pass around, and publishes them to the
**[business-review release](https://github.com/AshokReddy010/olist-analytics-engineering/releases/tag/business-review)**.

| | |
|:--|:--|
| ![The workbook's Summary sheet](docs/images/business-review-workbook.jpg) | ![The deck's headline slide](docs/images/business-review-headline.jpg) |
| **The workbook is a model, not a paste.** The warehouse figures go in as raw counts and sums (blue); every rate, average, share and change is an Excel formula (624 of them). The month on the Summary sheet is a drop-down: pick March 2018 and Summary, States and Categories recalculate for it. The Sellers sheet takes the scorecard thresholds as editable inputs and re-flags sellers when you change them. | **The deck states what the data shows.** Eight slides with native, editable charts. No headline is typed in: "Revenue of R$997k, up 51% on a year ago and down 4.1% on July" is computed, so the deck stays true for any month. Run it for March 2018 and the headline becomes "Revenue of R$1.15m, up 171% on a year ago and up 17.7% on February", and the states slide names ES as the state with the most late deliveries. |

![The deck's delivery slide](docs/images/business-review-delivery.jpg)

How it is kept honest:

- **One definition of each number.** Revenue, orders, the late delivery rate and the review score follow the dbt
  semantic layer, so the workbook, the deck and the app agree. A test checks that the state and category breakdowns
  add back to the monthly totals (category revenue reconciles to order revenue to the cent).
- **The formulas are tested, not just written.** In CI, LibreOffice opens the workbook with the month switched to
  March 2018 and recalculates it; the test compares Summary, States and Categories with the warehouse and fails on
  any `#VALUE!`, `#REF!` or `#DIV/0!`.
- **Partial months are left out by a rule, not by hand.** A month is reported when it has at least 500 orders, which
  keeps January 2017 to August 2018: the public extract has a gap in late 2016 and stops part-way through September
  2018.

```bash
python -m reporting.business_review                   # the latest complete month, into reports/
python -m reporting.business_review --month 2018-03   # any reported month
```

The [Business review workflow](.github/workflows/business-review.yml) runs on every change to the models or the
report, and on demand with a month.

## Testing and quality gates

Every pull request and every merge to `main` runs all of this in GitHub Actions; nothing deploys unless it passes.

| Layer | What runs | Count |
|:--|:--|--:|
| Data | dbt data tests (keys, relationships, ranges, SCD2 validity, reconciliations) and unit tests, on a full rebuild that replays the seller history | 121 + 4 |
| Contracts | enforced dbt model contracts; the semantic layer validated against the warehouse | 4 models |
| API | contract and integration tests against the real build: revenue and orders reconcile exactly to the semantic layer, split series add up to totals, filters narrow, sorts sort, every state, category and payment value works on every filtered endpoint; CI fails below 90% line coverage of the API and reporting code (98% today) | 47 |
| Search | review search precision at 10 on 22 questions judged by the orders' facts must stay at or above 65%, 3× the base rate and above the original search; no indexed passage may contain personal data | 2 checks |
| Types | the app's TypeScript types are regenerated from the API's OpenAPI spec and must match what is committed | 1 check |
| App | ESLint, strict `tsc`, Vitest unit tests | 7 |
| End to end | Playwright on desktop and phone: every page loads with data and no errors, axe finds no serious accessibility issues, and every control on every page is exercised (filters, search, sorting, paging, drawers, compare, map, scoring form, slider, exports, asking the reviews) | 49 |
| Slim CI | on pull requests, a separate job builds only the dbt models a change touches and everything downstream (`state:modified+`), against main's manifest and a copy of main's warehouse; the full rebuild still runs | 1 job |
| Image | the production image is built, started read-only as a non-root user, and checked over HTTP | 1 |
| Load | [`load_test.py`](scripts/load_test.py): the app's request mix, half of it filtered by state, from concurrent clients; CI fails on any error or a p95 over budget. Locally on one worker: 169 requests/s and p95 208 ms at 20 clients, p95 29 ms for a single user | 1 |

Before release the live site was also checked directly: 3,825 requests covering every filter value and 150 random
combinations (no failures, median 0.40 s on the free instance), more than 3,000 deliberately malformed inputs (none
caused a server error), and the full Playwright suite against the deployed URL.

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

### Late delivery and review scores (R)

**[Read the study](analysis/delivery_reviews/study.md)**: a statistical analysis in R of 95,560 delivered,
reviewed orders.

![Average review score by delivery against the promised date](analysis/delivery_reviews/figures/dose-response-1.png)

- A late order is reviewed **1.93 stars lower** than an on-time order **from the same seller** (95%
  interval 1.88 to 1.99). It is 16.3 times as likely to get a one or two star review.
- The estimate holds across three models: the raw gap; one with order value, freight, items, state and month; and
  a within-seller model with errors clustered by seller. So it is not that weak sellers are both late and poorly
  reviewed for other reasons.
- The late share alone explains 84% of the month-to-month movement in the marketplace's average review,
  including the dip of February and March 2018.
- Methods: bootstrap intervals, robust and clustered standard errors (sandwich, lmtest), a logistic model for negative
  reviews, and a dose-response view by days late. CI rebuilds the warehouse, reruns the study and fails if the
  findings drift from the committed write-up ([workflow](.github/workflows/delivery-study.yml)).

## Data quality checks that found something

The project has 121 data tests. Three are set to warn rather than fail, because they describe real problems in the source data that are worth reporting, not hiding:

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
| Data tests | 121 | keys, relationships, accepted values and ranges, SCD2 ranges with no overlaps or gaps |
| Reconciliation (of the 121) | 4 | item prices reconcile to source; items plus freight reconcile to order value per month (custom generic test `reconciles_to`) |
| Unit tests | 4 | funnel flags, the repeat-customer rule, SCD2 validity, the incremental 3-day lookback |
| Contracts | 3 models | `dim_customers`, `mart_funnel_by_origin`, `dim_date`: names and types enforced at build time |
| API tests | 38 | status codes, response shapes, filtering, validation, caching headers, and checks against the real build |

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

The API has 41 endpoints in 13 routers (overview, sales, orders, customers, products, sellers, delivery, reviews,
funnel, forecast, metrics, quality, search). Every list endpoint takes the same global filters (`start`, `end`,
`state`, `category`, `payment_type`); the full reference is at `/docs` and in the app's About page. A few examples:

| Endpoint | Returns |
|:--|:--|
| `GET /api/overview/kpis` | eight headline figures against the previous period, or a flag when that period is too thin to compare |
| `GET /api/orders?q=&status=&late_only=&sort=&limit=&offset=` | order search with server-side filters, sorting and paging |
| `GET /api/sellers/scorecard` | every seller against the four marketplace standards |
| `GET /api/delivery/routes` | average days and late rate from each seller state to each customer state |
| `POST /api/lead-score` | a new lead's model score, decile and that decile's observed close rate |
| `GET /api/whatif/delivery?shift_days=` | expected reviews and late rate if every delivery moved by n days |
| `GET /api/metrics/{name}/values` | semantic-layer values at any grain, optionally broken down |

Integration tests run against the real build and check that the numbers hold together: overview revenue and orders
reconcile exactly to the semantic layer, split series add up to the total, filters narrow, sorts sort.

**The app** (`web/`) is served by the same service. Global filters live in the URL, so any view can be shared;
Ctrl+K searches orders, sellers, customers, products, categories, states and metrics. Its TypeScript types are
generated from the API's OpenAPI spec, and CI fails if they drift, so a backend change that would break a page breaks
the build instead. Responses carry `x-request-id`, `server-timing` and `cache-control` headers; the database is
opened read-only; the container runs as a non-root user with a read-only file system.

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
cd web && npm ci && npm run build && cd ..               # Node 22; the API serves web/dist
uvicorn api.main:app --reload                           # http://localhost:8000
```

To work on the app with hot reload, run `npm run dev` in `web/` (it proxies `/api` to port 8000). Checks:
`npm run lint`, `npm run typecheck`, `npm test`, and `npx playwright test` against a running server. After changing
the API, run `python scripts/export_openapi.py` and `npm run gen:api`.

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
| `api/` | FastAPI service: routers, shared filters, response schemas and the API tests |
| `web/` | the React and TypeScript app, its unit tests and Playwright end-to-end tests |
| `scripts/` | history replay, serving-database build, the review search index, exports and lead scoring |
| `analysis/` | the delivery and reviews study (R) and the review search evaluation |
| `docs/` | design document, architecture decision records, runbook |
| `dashboard/`, `site/` | Power BI file; the static dashboard and dbt docs published on GitHub Pages |
| `.github/` | CI and deploy workflows, pull request and issue templates, code owners |

## Tools

dbt Core, dbt-duckdb, DuckDB, dbt_utils, MetricFlow (dbt semantic layer), SQL, Python (pandas, scikit-learn),
FastAPI, Pydantic, React, TypeScript, Vite, TanStack Query and Table, ECharts, Vitest, Playwright, axe, Docker, GitHub Actions, GitHub Container Registry, sqlfluff, ruff, pytest, Power BI (DAX), Excel and PowerPoint (openpyxl, python-pptx), LibreOffice, R (dplyr, ggplot2, sandwich, lmtest, R Markdown).

## Data

[Brazilian E-Commerce Public Dataset by Olist](https://www.kaggle.com/datasets/olistbr/brazilian-ecommerce) and
[Marketing Funnel by Olist](https://www.kaggle.com/datasets/olistbr/marketing-funnel-olist), both from Kaggle. Orders
run from 2016 to 2018; marketing leads from June 2017 to May 2018. The seller relocations in `seeds/` are simulated.

## Author

Ashok Reddy Bhimavarapu · [LinkedIn](https://www.linkedin.com/in/ashokreddy1) · [GitHub](https://github.com/AshokReddy010)
