-- One row per item, with whether the seller handed the order to the carrier after the item's shipping deadline:
-- the seller-accountable delay (the rest of a late delivery is the carrier's).
select
    i.order_id,
    i.order_item_number,
    i.seller_id,
    i.shipping_limit_at,
    o.shipped_at,
    o.order_status,
    o.order_status in ('canceled', 'unavailable') as is_cancelled,
    case
        when o.shipped_at is null then null
        else o.shipped_at > i.shipping_limit_at
    end as is_shipped_late
from {{ ref('stg_order_items') }} as i
inner join {{ ref('stg_orders') }} as o
    on i.order_id = o.order_id
