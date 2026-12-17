# Contributing

## Workflow

1. Open or pick an issue describing the change.
2. Branch from `main` (`feature/<short-name>` or `fix/<short-name>`).
3. Make the change with tests (see below), run `make lint test` locally (pre-commit runs the linters on commit:
   `pre-commit install` once).
4. Open a pull request using the template. CI must be green; the code owner reviews.
5. Squash-merge. Deploy runs automatically from `main`.

## Conventions

- **Layers:** staging models only rename, cast and clean one source; joins belong in intermediate; consumers read only
  marts. New marts declare their grain in the first comment line.
- **Naming:** `stg_<source>`, `int_<verb/entity>`, `fct_<event>`, `dim_<entity>`, `mart_<subject>`; booleans start
  with `is_` or `has_`; timestamps end with `_at`, dates with `_date`.
- **SQL style:** lower-case keywords, 4-space indents, explicit `as` for aliases, CTEs over subqueries;
  enforced by sqlfluff.
- **Tests:** every primary key gets `unique` and `not_null`; every foreign key a `relationships` test; any money a
  reconciliation; any rule with branches a unit test. Models the API or Power BI read keep an enforced contract.
- **Metrics:** never compute a business metric in a dashboard or in API code. Add it to `models/semantic/`, then to
  `PLAN` in `scripts/build_metric_store.py`.
- **API:** every endpoint has a Pydantic response model and a contract test; breaking changes bump the major version
  in `api/__init__.py` and are recorded in `CHANGELOG.md`.

## Commit messages

Imperative mood, one line under 72 characters, then a blank line and the why if it is not obvious.
