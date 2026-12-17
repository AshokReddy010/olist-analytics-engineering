# ADR 0003: Type 2 history for sellers with the snapshot timestamp strategy

Status: accepted (v2.0.0)

## Context
Sales were reported at the seller's current location. If a seller moves, every past report changes. The public data
has no history, so any history must be simulated for the design to be exercised.

## Decision
- Snapshot the seller profile with dbt's timestamp strategy on `updated_at`, the date a change took effect.
- Build `dim_sellers_history` with a surrogate key per version, `valid_from` / `valid_to`, and `is_current`; the first
  version is valid from 1900 so sales before any recorded change still join.
- Join `fct_order_items` to the version valid on the order date.
- Simulate history with a seeded, committed change feed (3% of sellers per batch, two dated batches) and replay it in
  order (`scripts/replay_history.sh`), clearly labelled as simulated.

## Alternatives
- Check strategy: detects changes without an update timestamp, but validity would start on the snapshot's run date,
  which is wrong for back-dated changes.
- Type 1 (overwrite): simplest, but rewrites history, which is the problem being solved.

## Consequences
- 868 sales keep the state they were made in instead of the seller's current state.
- Tests guard the history: one current version per seller, no overlapping or missing date ranges, every sale finds a
  version.
