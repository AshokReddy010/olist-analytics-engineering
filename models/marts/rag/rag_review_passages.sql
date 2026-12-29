-- The governed corpus behind review search and any retrieval-augmented assistant: one passage per review with
-- customer text, personal data redacted, and the facts a reader needs to cite and filter it. Nothing outside this
-- table is indexed, so what an assistant can quote is decided, tested and documented here.
with reviews as (
    select
        review_id,
        min(order_id) as order_id,
        count(*) as order_count,
        any_value(review_score) as review_score,
        any_value(review_created_date) as review_created_date,
        any_value(purchase_month) as purchase_month,
        any_value(customer_state) as customer_state,
        bool_or(is_late) as is_late,
        bool_and(is_delivered) as is_delivered,
        any_value(comment_title) as comment_title,
        any_value(comment_message) as comment_message
    from {{ ref('fct_reviews') }}
    where has_comment
    group by review_id
),

categories as (
    select
        order_id,
        mode(category_name) as category_name
    from {{ ref('fct_order_items') }}
    group by order_id
),

passages as (
    select
        r.*,
        c.category_name,
        trim(concat_ws('. ', nullif(trim(r.comment_title), ''), nullif(trim(r.comment_message), ''))) as raw_text
    from reviews as r
    left join categories as c
        on r.order_id = c.order_id
)

select
    review_id as passage_id,
    review_id,
    order_id,
    order_count,
    {{ redact_pii('raw_text') }} as passage_text,
    {{ count_pii('raw_text') }} as redaction_count,
    length(raw_text) as text_length,
    md5(raw_text) as content_hash,
    'pt-BR' as language,
    length(raw_text) >= 4 and regexp_matches(raw_text, '[A-Za-zÀ-ÿ]{2}') as is_retrievable,
    case
        when length(raw_text) < 4 then 'too_short'
        when not regexp_matches(raw_text, '[A-Za-zÀ-ÿ]{2}') then 'no_words'
    end as exclusion_reason,
    review_score,
    review_score <= 2 as is_negative,
    review_created_date,
    purchase_month,
    customer_state,
    category_name,
    is_delivered,
    is_late,
    'fct_reviews' as source_model,
    {{ audit_columns() }}
from passages
