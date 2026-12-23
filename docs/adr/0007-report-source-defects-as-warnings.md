# ADR 0007: Report defects in the source data as warnings, not failures

Status: accepted (v2.0.0)

## Context
Some dbt tests describe the source data rather than the models: two product categories have no English
translation, 249 orders' payments do not match their value, and one lead closed two days before its first
contact. Failing the build on these would block every deploy over data the project cannot fix.

## Decision
- Tests that describe the source run with `severity: warn`; tests that describe the models fail the build.
- Each warning is handled in the models (the Portuguese category name as a fallback, the order value as the
  revenue of record) and reported in the README and on the app's data-quality page, with counts.
- The serving database keeps the full test results, so the app shows passes, warnings and failures from the build
  that produced the data on screen.

## Alternatives
- Fail on everything: correct in spirit, but the build would never pass on this dataset.
- Filter the bad rows out silently: the numbers would look clean and be quietly wrong.

## Consequences
- A warning can hide a new problem of the same kind. The counts are published, so a change in a count is visible.
