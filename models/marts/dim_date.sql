-- One row per calendar day, 2016-01-01 to 2019-12-31. The conformed date dimension for every fact table, and the
-- time spine the semantic layer (MetricFlow) uses to fill gaps and compute cumulative and period-over-period metrics.
with days as (

    {{ dbt_utils.date_spine(
        datepart="day",
        start_date="cast('2016-01-01' as date)",
        end_date="cast('2020-01-01' as date)"
    ) }}

)

select
    cast(date_day as date) as date_day,
    cast(strftime(date_day, '%Y%m%d') as integer) as date_key,
    year(date_day) as year,
    quarter(date_day) as quarter,
    month(date_day) as month,
    strftime(date_day, '%B') as month_name,
    cast(date_trunc('week', date_day) as date) as week_start,
    cast(date_trunc('month', date_day) as date) as month_start,
    isodow(date_day) as iso_day_of_week,
    strftime(date_day, '%A') as day_name,
    isodow(date_day) >= 6 as is_weekend
from days
