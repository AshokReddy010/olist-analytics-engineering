# ADR 0001: dbt on DuckDB as the warehouse

Status: accepted (v1.0.0, reaffirmed in v2.0.0)

## Context
The project must be reproducible by anyone, including reviewers, at no cost, from a fresh clone. The data is about
1.5 million rows across 10 CSV files.

## Decision
Use dbt Core with the dbt-duckdb adapter. DuckDB reads the CSV files directly as dbt sources and stores the
warehouse in one local file.

## Consequences
- Clone, install and build in minutes with no account, credentials or bill. CI rebuilds from zero on every push.
- The SQL is standard enough to move to Snowflake, BigQuery or Postgres by changing the adapter and a few functions
  (`qualify`, `arg_max`, `filter (where ...)` are the main DuckDB-isms).
- DuckDB allows one writer at a time, which fits a batch pipeline; it is not a multi-user warehouse.
