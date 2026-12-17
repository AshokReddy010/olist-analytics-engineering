-- One row per review and order (a few reviews cover several orders), with the delivery the customer experienced.
-- Comment text is kept as written (Portuguese); has_comment flags reviews with any text.
select
    r.review_id,
    r.order_id,
    r.review_score,
    r.comment_title,
    r.comment_message,
    coalesce(trim(r.comment_message), '') <> '' or coalesce(trim(r.comment_title), '') <> '' as has_comment,
    r.review_created_date,
    r.review_answered_at,
    o.purchase_month,
    o.customer_state,
    o.order_status,
    o.is_delivered,
    o.is_late,
    o.delivery_delta_days,
    o.days_to_deliver,
    r.review_score <= 2 as is_negative,
    {{ audit_columns() }}
from {{ ref('stg_order_reviews') }} as r
inner join {{ ref('int_orders_enriched') }} as o
    on r.order_id = o.order_id
