-- Slim CI check: a comment-only change.
-- One row per seller with at least one order: performance against the marketplace standards in dbt_project.yml
-- (var seller_standards). A seller is rated only with enough orders; otherwise the status is 'not rated'.
{% set std = var('seller_standards') %}

with items as (

    select * from {{ ref('int_order_item_shipping') }}

),

orders as (

    -- one row per seller and order, so a seller is judged per order, not per item
    select
        i.seller_id,
        i.order_id,
        bool_or(i.is_cancelled) as is_cancelled,
        bool_or(i.is_shipped_late) as is_shipped_late,
        any_value(i.shipped_at) is not null as was_shipped
    from items as i
    group by i.seller_id, i.order_id

),

delivery as (

    select
        so.seller_id,
        so.order_id,
        o.is_late,
        o.is_delivered,
        o.review_score,
        o.days_to_deliver,
        o.purchased_at
    from orders as so
    inner join {{ ref('int_orders_enriched') }} as o
        on so.order_id = o.order_id

),

per_seller as (

    select
        o.seller_id,
        count(*) as orders,
        count(*) filter (where o.is_cancelled) as cancelled_orders,
        count(*) filter (where o.was_shipped) as shipped_orders,
        count(*) filter (where o.is_shipped_late) as late_shipped_orders,
        count(*) filter (where d.is_delivered and d.is_late is not null) as delivered_orders,
        count(*) filter (where d.is_late) as late_delivered_orders,
        count(d.review_score) as reviewed_orders,
        count(*) filter (where d.review_score <= 2) as negative_reviews,
        avg(d.review_score) as avg_review_score,
        avg(d.days_to_deliver) filter (where d.is_delivered) as avg_days_to_deliver,
        min(d.purchased_at) as first_order_at,
        max(d.purchased_at) as last_order_at
    from orders as o
    inner join delivery as d
        on o.seller_id = d.seller_id and o.order_id = d.order_id
    group by o.seller_id

),

rated as (

    select
        p.*,
        {{ safe_divide('p.late_shipped_orders', 'p.shipped_orders') }} as late_shipment_rate,
        {{ safe_divide('p.late_delivered_orders', 'p.delivered_orders') }} as late_delivery_rate,
        {{ safe_divide('p.negative_reviews', 'p.reviewed_orders') }} as negative_review_rate,
        {{ safe_divide('p.cancelled_orders', 'p.orders') }} as cancellation_rate
    from per_seller as p

)

select
    r.seller_id,
    s.seller_city,
    s.seller_state,
    s.revenue,
    r.orders,
    r.cancelled_orders,
    r.shipped_orders,
    r.late_shipped_orders,
    r.delivered_orders,
    r.late_delivered_orders,
    r.reviewed_orders,
    r.negative_reviews,
    r.avg_review_score,
    r.avg_days_to_deliver,
    r.first_order_at,
    r.last_order_at,
    r.late_shipment_rate,
    r.late_delivery_rate,
    r.negative_review_rate,
    r.cancellation_rate,
    coalesce(r.late_shipment_rate > {{ std.max_late_shipment_rate }}, false) as fails_late_shipment,
    coalesce(r.late_delivery_rate > {{ std.max_late_delivery_rate }}, false) as fails_late_delivery,
    coalesce(r.negative_review_rate > {{ std.max_negative_review_rate }}, false) as fails_negative_reviews,
    coalesce(r.cancellation_rate > {{ std.max_cancellation_rate }}, false) as fails_cancellations,
    case
        when r.orders < {{ std.min_orders_for_status }} then 'not rated'
        when (
            cast(coalesce(r.late_shipment_rate > {{ std.max_late_shipment_rate }}, false) as integer)
            + cast(coalesce(r.late_delivery_rate > {{ std.max_late_delivery_rate }}, false) as integer)
            + cast(coalesce(r.negative_review_rate > {{ std.max_negative_review_rate }}, false) as integer)
            + cast(coalesce(r.cancellation_rate > {{ std.max_cancellation_rate }}, false) as integer)
        ) >= 2 then 'at risk'
        when (
            coalesce(r.late_shipment_rate > {{ std.max_late_shipment_rate }}, false)
            or coalesce(r.late_delivery_rate > {{ std.max_late_delivery_rate }}, false)
            or coalesce(r.negative_review_rate > {{ std.max_negative_review_rate }}, false)
            or coalesce(r.cancellation_rate > {{ std.max_cancellation_rate }}, false)
        ) then 'needs attention'
        else 'good standing'
    end as standing,
    {{ audit_columns() }}
from rated as r
inner join {{ ref('dim_sellers') }} as s
    on r.seller_id = s.seller_id
