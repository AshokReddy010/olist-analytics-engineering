-- Fails if any indexed passage still contains text that looks like personal data (the same patterns the redaction
-- uses), so a change to the patterns or to the source cannot let it through unnoticed.
select
    passage_id,
    passage_text
from {{ ref('rag_review_passages') }}
where {{ count_pii('passage_text') }} > 0
