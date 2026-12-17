-- One row per customer who completed an order: recency, frequency and monetary value, scored 1 to 5 and named
-- in segments. Recency is measured from the day after the last order in the data (2018-08-30 data end), because
-- the extract is historical; with live data it would be measured from today.
-- Frequency is mostly 1 in this marketplace (3% ever order twice), so it is scored by count, not by quintile.
with base as (

    select
        customer_unique_id,
        customer_state,
        cohort_month,
        order_count,
        lifetime_value,
        last_order_at,
        date_diff(
            'day', last_order_at, (select max(c.last_order_at) from {{ ref('dim_customers') }} as c) + interval 1 day
        ) as recency_days
    from {{ ref('dim_customers') }}
    where order_count > 0

),

scored as (

    select
        *,
        6 - ntile(5) over (order by recency_days) as r_score,
        case when order_count >= 4 then 5 when order_count = 3 then 4 when order_count = 2 then 3 else 1 end as f_score,
        ntile(5) over (order by lifetime_value) as m_score
    from base

)

select
    customer_unique_id,
    customer_state,
    cohort_month,
    recency_days,
    order_count as frequency,
    lifetime_value as monetary,
    r_score,
    f_score,
    m_score,
    case
        when f_score >= 3 and r_score >= 4 then 'Champions'
        when f_score >= 3 then 'Loyal, slipping'
        when r_score >= 4 and m_score >= 4 then 'New, high value'
        when r_score >= 4 then 'New'
        when r_score = 3 then 'Needs attention'
        when m_score >= 4 then 'At risk, high value'
        else 'Hibernating'
    end as segment,
    {{ audit_columns() }}
from scored
