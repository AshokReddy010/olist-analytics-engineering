-- The seller profile as the source system would show it after change batch `seller_batch`.
-- Batch 0 is the original Kaggle file (valid from 2016-01-01); batches 1 and 2 are the simulated relocations in
-- seeds/seller_changes.csv. The snapshot snap_sellers reads this model; replaying the batches in order
-- (scripts/replay_history.sh) builds the SCD2 history the way daily snapshots would have in production.
with changes as (

    select *
    from {{ ref('seller_changes') }}
    where batch <= {{ var('seller_batch', 2) }}
    qualify row_number() over (partition by seller_id order by batch desc) = 1

)

select
    s.seller_id,
    s.zip_code_prefix,
    coalesce(c.seller_city, s.city) as city,
    coalesce(c.seller_state, s.state) as state,
    coalesce(c.effective_at, cast('2016-01-01' as timestamp)) as updated_at
from {{ ref('stg_sellers') }} as s
left join changes as c
    on s.seller_id = c.seller_id
