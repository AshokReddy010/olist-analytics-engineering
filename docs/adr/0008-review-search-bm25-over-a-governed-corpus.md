# ADR 0008: Review search with BM25 over a governed corpus, chosen by evaluation

Status: accepted (v3.3.0)

## Context
42,380 review comments are the only place customers say why they are unhappy, and the app could find a comment
only by exact phrase (no result for 8 of 22 natural questions). Any search, and any retrieval-augmented assistant
built later, will show customer text to people, so what may be retrieved has to be decided and tested, and
customers typed phone numbers, tax ids and invoice numbers into their comments. The live app runs on Render's free
tier (512 MB of memory, no GPU) and must cost nothing.

## Decision
- One dbt model, `rag_review_passages`, is the only text that is indexed: one passage per review, personal data
  replaced with labels by a single macro, an enforced contract, and a test that fails the build if any pattern
  remains. Too-short and wordless passages are kept, flagged and not indexed.
- The index is built as plain DuckDB tables in the serving database (BM25 postings and LSA vectors), so the API
  needs no search engine, model download or extension.
- Four ranking methods are implemented and measured on questions judged by the orders' facts. BM25 measured best
  (75% precision at 10, against 66% hybrid, 52% LSA and 28% for the original search) and is the default.
- CI enforces a floor on the default method and the no-personal-data test.

## Alternatives
- A multilingual transformer embedding model: better at meaning in principle, but loading one at query time does
  not fit alongside the API in 512 MB on the free tier. The evaluation harness is method-agnostic, so a model can be
  compared on the same questions when it can be hosted.
- DuckDB's full-text-search extension: BM25 built in, but it is installed from DuckDB's extension server, a network
  dependency for a read-only app, and its tokenizer would differ from the one the evaluation uses. The hand-built
  index is one short script, shares its tokenizer with the API, and is tested.
- Hybrid as the default because it is the usual recommendation: it measured 9 points worse here.
- Hand-labelled relevance judgements: more precise, but they test the labeller as much as the search, and 22
  questions × 4 methods × 10 results is 880 judgements to keep up to date.

## Consequences
- Every answer cites its order and every word is a customer's own; there is nothing to hallucinate.
- People's names typed into comments are not redacted; that needs a name list or an entity model.
- The serving database grows from 64 MB to 108 MB, mostly the LSA vectors.
