# ADR 0006: Forecast revenue with damped Holt and publish its back-tested error

Status: accepted (v3.0.0)

## Context
The forecast page needs six months of monthly revenue. The history is 20 complete months (January 2017 to August 2018) with
strong growth that was already slowing, and no repeated year to estimate seasonality from.

## Decision
- Damped Holt (additive trend): level and trend smoothing, with a damping factor that flattens growth instead of
  extending it forever. α, β and φ are chosen on the history by the smallest one-step error over a small grid
  (the chosen values are α 0.4, β 0.05, φ 0.9).
- Hold out the last 4 known months, fit on the months before them, and publish the error on the held-out months
  (13.2% mean absolute percentage error) next to the forecast.
- A band of ±1.96 one-step standard errors, widening with the square root of the horizon.
- Computed in NumPy at build time and stored in the serving database; the API only reads it.

## Alternatives
- Seasonal models (Holt-Winters, SARIMA): need at least two full years to estimate a season; this history has one.
- Undamped Holt: extends the latest trend indefinitely; for growth that is already slowing, damping is the safer
  default.
- A forecasting library (Prophet, statsmodels): heavier dependencies for a 20-point series.

## Consequences
- The source data stops in August 2018, so the page says plainly that this is a back-test of the method, not a
  live forecast.
- The band is approximate: it assumes independent one-step errors.
