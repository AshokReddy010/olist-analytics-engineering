# Review search: a governed corpus for retrieval

Olist customers wrote 42,380 review comments (in Portuguese). Before this, the app could only find a comment that
contained the exact phrase typed, newest first. Review search answers a question with the reviews most relevant to
it, cites the order behind each one, and summarises what the top 50 have in common. The same corpus is ready to feed
a retrieval-augmented assistant (RAG): the hard part of RAG on company data is deciding what text may be retrieved,
proving it holds no personal data, and measuring whether retrieval finds the right passages. That is what this
covers. There is no language model in the loop; every word shown is a customer's own, with its source.

## Data card: `rag_review_passages`

| | |
|:--|:--|
| Grain | one passage per review with any text (title and comment joined) |
| Source | `fct_reviews`, joined to the order's main product category |
| Rows | 42,380 passages; 41,438 retrievable, 874 too short (under 4 characters), 68 with no word at all ("*****") |
| Language | Portuguese (pt-BR), kept as written |
| Personal data | replaced with labels before indexing: web links, email addresses, CPF and CNPJ tax ids, phone numbers and any run of 6 or more digits (invoice, order and tracking numbers). 22 passages had 30 items redacted. |
| Not detected | people's names typed into the text (no name list or entity model is used); see Limits |
| Citation | `review_id` and `order_id` on every passage, so every answer points back to the order |
| Filters | score, negative (1 or 2 stars), state, category, delivered, late, review date, purchase month |
| Lineage | `_built_at` and `_dbt_invocation_id` on every row; `content_hash` (MD5 of the original text) to spot duplicates and changes |
| Owner | analytics engineering (in the model's `meta`) |

Guarantees, checked on every build:

- An enforced dbt contract: names, types and not-null keys cannot drift.
- `assert_no_personal_data_in_rag_passages` fails the build if any passage still matches a personal-data pattern.
  The patterns live in one macro (`macros/redact_pii.sql`), used by both the model and the test.
- Unique passage ids, a relationship test back to `fct_reviews`, accepted values for score, language and exclusion
  reason, and a non-negative redaction count.
- An API test that the served passages contain no such pattern and that the redaction labels are present.

## Retrieval

`scripts/review_index.py` builds two indexes from the retrievable passages into the serving database, in about 5
seconds, as plain DuckDB tables. The API therefore needs no search engine, no model download and no DuckDB extension
at run time, which keeps it inside Render's free tier.

- **Terms.** `api/text.py` lower-cases, drops function words, keeps negations whole ("não" is what turns a review
  into a complaint), stems with the Snowball Portuguese stemmer ("atrasou", "atrasado", "atraso" → "atras") and
  removes accents, so "nao" and "não" match. The index build and the API share this code.
- **BM25.** A postings table (8,573 terms, 292,947 postings), inverse document frequencies and passage lengths. A
  query is one SQL join and sum, with k1 = 1.2 and b = 0.75.
- **LSA.** TF-IDF over the same terms reduced to 128 dimensions by a truncated SVD fitted on this corpus (59% of the
  variance). Each term's 128 weights are stored, so a query vector is the sum of its terms' rows, compared to every
  passage by cosine similarity.
- **Hybrid.** Reciprocal rank fusion (k = 60) of the top 100 from each.

`GET /api/reviews/ask?q=…&method=bm25|hybrid|lsa|keyword&negative_only=&state=&limit=` returns the ranked passages
with their citations and an evidence block for the top 50: average score, share of 1 and 2 star reviews, share
delivered late, and the most common categories and states.

## Evaluation

There are no relevance labels for these reviews, and labelling by reading them would test the labeller as much as
the search. Instead each test question has a rule written on the order's facts, which the text-based methods cannot
see: "the product never arrived" counts a passage as relevant when the order was not delivered or was late; "the
watch stopped working" when the order's category is watches. 22 questions in 9 intents (`analysis/review_search/queries.yml`).

Precision at 10 is the share of the first 10 results that meet the rule. The average base rate, the chance that a
random passage meets it, is 15%. Full results, per intent and per question: [results.md](../analysis/review_search/results.md).

| Method | Precision at 10 | Lift over base rate | Questions with no result |
|:--|--:|--:|--:|
| **bm25 (default)** | 75% | 5.2× | 0% |
| hybrid | 66% | 4.6× | 0% |
| lsa | 52% | 3.6× | 0% |
| keyword (the original search) | 28% | 1.9× | 36% |

BM25 and the original search are exact and give the same figures on every build. The SVD behind LSA and hybrid
uses floating point, so their figures move by about a point between machines (CI measured 66% and 51%).

The fancier methods lost. LSA blurs product words into general sentiment: for "perfume original" it returns praise
for anything (5% perfume against 90% for BM25). It does help on some complaints ("o produto não chegou": 90% against
60%), and fusing it in still costs 9 points on average, so BM25 is the default and the others stay selectable.
CI fails if the default drops below 65% precision at 10, below 3× the base rate, or to the original search's level.

## Limits

- **Weak labels.** A late order's review may be about something else, and a delighted customer may write about
  delivery. That lowers every method's score alike; it does not favour one. 22 questions is a small set, and the
  choice of default was made on it, so the gap between BM25 and hybrid is more certain than the exact numbers.
- **Names are not redacted.** Customers sometimes sign with a first name. Detecting names needs a name list or an
  entity model; neither is in the build yet. The corpus is published only inside this demo, from a public dataset.
- **No generation.** Writing a prose answer from the passages would need a language model, which costs money to run
  and would have to be evaluated for faithfulness. The evidence block gives the same summary as counts, which cannot
  be wrong about what the passages say.
- **Portuguese only.** Questions in English find little; the example questions on the page come with translations.
