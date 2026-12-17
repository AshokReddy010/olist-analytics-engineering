-- One row per item sold, with its product category and the order's date and status.
-- seller_sk is the version of the seller (dim_sellers_history) that was valid when the order was placed:
-- a point-in-time join, so a seller who later moves keeps their old location on their old sales.
select
    i.order_id,
    i.order_item_number,
    i.product_id,
    p.category_name,
    i.seller_id,
    h.seller_sk,
    h.seller_state as seller_state_at_sale,
    o.customer_unique_id,
    o.purchase_date,
    o.purchase_month,
    o.order_status,
    o.is_cancelled,
    i.item_price,
    i.freight_value,
    {{ audit_columns() }}
from {{ ref('stg_order_items') }} as i
inner join {{ ref('int_orders_enriched') }} as o
    on i.order_id = o.order_id
left join {{ ref('int_products_translated') }} as p
    on i.product_id = p.product_id
left join {{ ref('dim_sellers_history') }} as h
    on
        i.seller_id = h.seller_id
        and o.purchased_at >= h.valid_from
        and o.purchased_at < h.valid_to
