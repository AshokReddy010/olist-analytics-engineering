@echo off
rem Windows version of scripts/replay_history.sh: replay the seller change batches into the snapshot, then build.
dbt seed || exit /b 1
for %%b in (0 1 2) do (
  dbt run --select stg_sellers stg_seller_profile --vars "{seller_batch: %%b}" || exit /b 1
  dbt snapshot --vars "{seller_batch: %%b}" || exit /b 1
)
rem Unit tests run after the data (dbt needs fct_orders to exist to unit-test the incremental model).
dbt build --exclude "test_type:unit" || exit /b 1
dbt test --select "test_type:unit" || exit /b 1
