"""Ranking review passages for a question, over the index built by scripts/review_index.py.

Four methods, so they can be compared on the same questions (analysis/review_search/evaluate.py):

- keyword: the original search, the whole phrase as a substring, newest first.
- bm25 (the default): keyword ranking over stemmed terms, so word order and word endings stop mattering.
- lsa: similarity in the 128-dimension latent semantic space, which also finds passages that share no word with the
  question but are about the same thing.
- hybrid: reciprocal rank fusion of bm25 and lsa, k = 60.

bm25 is the default because it measured best: 75% precision at 10 against 66% for hybrid and 52% for lsa
(analysis/review_search/results.md). LSA blurs product words ("perfume", "brinquedo") into general sentiment; it
helps only on some complaint questions, which is not enough to make it the default.
"""
from __future__ import annotations

import math
from collections import Counter
from typing import Literal

from .db import ServingDB
from .text import terms

Method = Literal["hybrid", "bm25", "lsa", "keyword"]
METHODS: tuple[str, ...] = ("bm25", "hybrid", "lsa", "keyword")
DEFAULT: str = "bm25"
K1, B, RRF_K, POOL = 1.2, 0.75, 60, 100


def _filters(negative_only: bool, state: str | None) -> tuple[str, list]:
    where, params = [], []
    if negative_only:
        where.append("rp.is_negative")
    if state:
        where.append("rp.customer_state = ?")
        params.append(state)
    return (" and " + " and ".join(where)) if where else "", params


def bm25(db: ServingDB, q_terms: list[str], k: int, negative_only: bool = False, state: str | None = None) -> list[str]:
    if not q_terms:
        return []
    extra, params = _filters(negative_only, state)
    avgdl = db.one("select avg_doc_len from review_index_info")["avg_doc_len"]
    rows = db.rows(f"""
        with q as (select unnest(?::varchar[]) as term)
        select p.passage_id,
               sum(t.idf * p.tf * {K1 + 1} / (p.tf + {K1} * (1 - {B} + {B} * d.doc_len / ?))) as score
        from q join review_postings p using (term) join review_terms t using (term)
        join review_doc_len d using (passage_id) join review_passages rp using (passage_id)
        where true {extra}
        group by p.passage_id order by score desc, p.passage_id limit ?""", [q_terms, avgdl, *params, k])
    return [r["passage_id"] for r in rows]


def query_vector(db: ServingDB, q_terms: list[str]) -> list[float] | None:
    counts = Counter(q_terms)
    rows = db.rows("select term, vec from review_term_vectors where term in (select unnest(?::varchar[]))",
                   [list(counts)])
    if not rows:
        return None
    vec = [0.0] * len(rows[0]["vec"])
    for r in rows:
        w = 1 + math.log(counts[r["term"]])          # the sublinear term frequency the index was built with
        vec = [a + w * b for a, b in zip(vec, r["vec"], strict=True)]
    return vec if any(vec) else None


def lsa(db: ServingDB, q_terms: list[str], k: int, negative_only: bool = False, state: str | None = None) -> list[str]:
    vec = query_vector(db, q_terms)
    if vec is None:
        return []
    extra, params = _filters(negative_only, state)
    rows = db.rows(f"""
        select v.passage_id from review_vectors v join review_passages rp using (passage_id)
        where true {extra}
        order by array_cosine_similarity(v.vec, ?::float[{len(vec)}]) desc, v.passage_id limit ?""",
                   [*params, vec, k])
    return [r["passage_id"] for r in rows]


def keyword(db: ServingDB, q: str, k: int, negative_only: bool = False, state: str | None = None) -> list[str]:
    extra, params = _filters(negative_only, state)
    rows = db.rows(f"""select passage_id from review_passages rp where passage_text ilike ? {extra}
                       order by review_created_date desc, passage_id limit ?""", [f"%{q.strip()}%", *params, k])
    return [r["passage_id"] for r in rows]


def rank(db: ServingDB, q: str, method: str = DEFAULT, k: int = 10, negative_only: bool = False,
         state: str | None = None) -> list[str]:
    """Passage ids, best first."""
    if method == "keyword":
        return keyword(db, q, k, negative_only, state)
    q_terms = terms(q)
    if method == "bm25":
        return bm25(db, q_terms, k, negative_only, state)
    if method == "lsa":
        return lsa(db, q_terms, k, negative_only, state)
    fused: dict[str, float] = {}
    for ranking in (bm25(db, q_terms, POOL, negative_only, state), lsa(db, q_terms, POOL, negative_only, state)):
        for i, pid in enumerate(ranking):
            fused[pid] = fused.get(pid, 0.0) + 1 / (RRF_K + i + 1)
    return [pid for pid, _ in sorted(fused.items(), key=lambda kv: (-kv[1], kv[0]))[:k]]
