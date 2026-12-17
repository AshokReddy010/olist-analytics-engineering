-- Slowly changing dimension (type 2): one row per seller per version of their profile.
-- seller_sk identifies the version; fct_order_items joins on it so each sale keeps the seller's location
-- at the time of the order, even after the seller moves.
select
    {{ dbt_utils.generate_surrogate_key(['seller_id', 'dbt_valid_from']) }} as seller_sk,
    seller_id,
    city as seller_city,
    state as seller_state,
    -- the first version of each seller is valid from the start of time, so sales before the first change still join
    case
        when row_number() over (partition by seller_id order by dbt_valid_from) = 1
            then cast('1900-01-01' as timestamp)
        else dbt_valid_from
    end as valid_from,
    dbt_valid_to as valid_to,
    dbt_valid_to = cast('9999-12-31' as timestamp) as is_current,
    row_number() over (partition by seller_id order by dbt_valid_from) as version,
    {{ audit_columns() }}
from {{ ref('snap_sellers') }}
