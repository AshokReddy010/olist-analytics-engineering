#!/usr/bin/env bash
# Rebuild the seller history from scratch: snapshot the seller profile as it was after each change batch, in order,
# the way a nightly `dbt snapshot` would have captured it in production. Then build and test everything.
set -euo pipefail
cd "$(dirname "$0")/.."
dbt seed
for batch in 0 1 2; do
  dbt run --select stg_sellers stg_seller_profile --vars "{seller_batch: $batch}"
  dbt snapshot --vars "{seller_batch: $batch}"
done
# Unit tests run after the data: dbt reads an incremental model's existing table to unit-test it, so on a brand-new
# database the incremental unit test can only run once fct_orders exists.
dbt build --exclude "test_type:unit"
cp target/run_results.json target/run_results_build.json      # the data-quality page reads both result files
dbt test --select "test_type:unit"
cp target/run_results.json target/run_results_unit.json
