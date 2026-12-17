# ADR 0002: Define metrics in the dbt semantic layer and serve them from a pre-computed database

Status: accepted (v2.0.0)

## Context
Revenue and other metrics were defined separately in the web export, in Power BI and in ad-hoc SQL. An API was needed
to serve metrics to an application.

## Decision
Define every metric once in MetricFlow YAML (`models/semantic/`). A build step queries MetricFlow for a fixed set of
metric, grain and breakdown combinations and writes the results, plus each metric's generated SQL, to a read-only
DuckDB file. The FastAPI service reads only that file.

## Alternatives
- Query MetricFlow per request: flexible, but the API would carry dbt, the warehouse and MetricFlow, and answer in
  seconds instead of milliseconds.
- Hand-written SQL per endpoint: fast to start, but recreates the drift this decision exists to remove.

## Consequences
- One definition per metric; the explorer shows the SQL behind every number.
- The API image is small, starts instantly, cannot modify data and needs no secrets.
- New combinations need a rebuild; the list lives in `scripts/build_metric_store.py`.
