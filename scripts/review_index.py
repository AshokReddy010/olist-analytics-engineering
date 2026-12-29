"""The review search index: built from the governed corpus (the rag_review_passages model) into the serving database.

Two indexes over the same passages, both stored as plain DuckDB tables so the API needs no search engine, no model
download and no extension at run time:

- BM25, the standard keyword ranking: a postings table (term, passage, count) plus each term's inverse document
  frequency and each passage's length. A query is a join and a sum.
- Latent semantic analysis (LSA): TF-IDF over the same terms, reduced to 128 dimensions with a truncated SVD fitted on
  this corpus. Passages that use different words for the same complaint ("atrasou", "demorou", "não chegou") land
  close together. Each term's 128 weights are stored, so the API projects a query by adding the rows of its terms.

The API fuses the two rankings (reciprocal rank fusion). analysis/review_search/evaluate.py measures all of them.
"""
from __future__ import annotations

import math
import sys
from collections import Counter
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from api.text import terms

DIMS = 128
K1, B = 1.2, 0.75          # the usual BM25 constants
SEED = 7


def _table(con: duckdb.DuckDBPyConnection, name: str, frame: pd.DataFrame, columns: str) -> None:
    """Create a typed table and fill it from a data frame in one statement (row-by-row inserts take minutes)."""
    con.execute(f"create table {name} ({columns})")
    con.register("frame", frame)
    con.execute(f"insert into {name} select * from frame")
    con.unregister("frame")


def build(con: duckdb.DuckDBPyConnection) -> dict:
    rows = con.execute("""
        select passage_id, review_id, order_id, passage_text, review_score, is_negative, review_created_date,
               purchase_month, customer_state, category_name, is_delivered, is_late, redaction_count
        from wh.rag_review_passages where is_retrievable order by passage_id""").fetchall()
    con.execute("""create table review_passages as
        select passage_id, review_id, order_id, passage_text, review_score, is_negative, review_created_date,
               purchase_month, customer_state, category_name, is_delivered, is_late
        from wh.rag_review_passages where is_retrievable""")
    ids = [r[0] for r in rows]
    tokens = [terms(r[3]) for r in rows]

    # BM25
    postings, df = [], Counter()
    for pid, toks in zip(ids, tokens, strict=True):
        counts = Counter(toks)
        df.update(counts.keys())
        postings += [(t, pid, c) for t, c in counts.items()]
    n = len(ids)
    _table(con, "review_postings", pd.DataFrame(postings, columns=["term", "passage_id", "tf"]),
           "term varchar, passage_id varchar, tf integer")
    _table(con, "review_terms", pd.DataFrame([(t, d, math.log(1 + (n - d + 0.5) / (d + 0.5))) for t, d in df.items()],
                                             columns=["term", "df", "idf"]),
           "term varchar primary key, df integer, idf double")
    _table(con, "review_doc_len", pd.DataFrame({"passage_id": ids, "doc_len": [len(t) for t in tokens]}),
           "passage_id varchar primary key, doc_len integer")
    con.execute("create index review_postings_term on review_postings (term)")

    # LSA
    vectorizer = TfidfVectorizer(analyzer=lambda toks: toks, min_df=2, sublinear_tf=True)
    x = vectorizer.fit_transform(tokens)
    svd = TruncatedSVD(n_components=DIMS, random_state=SEED, n_iter=7)
    docs = svd.fit_transform(x)
    norms = np.linalg.norm(docs, axis=1)
    keep = norms > 0          # a passage made only of rare words has no vector; BM25 still finds it
    docs = docs[keep] / norms[keep, None]
    vocab = vectorizer.get_feature_names_out()
    # A query's TF-IDF vector times the SVD components; storing idf * component per term makes that a sum of rows.
    term_rows = (svd.components_ * vectorizer.idf_).T.astype(np.float32)
    _table(con, "review_vectors", pd.DataFrame({"passage_id": [p for p, k in zip(ids, keep, strict=True) if k],
                                              "vec": list(docs.astype(np.float32))}),
           f"passage_id varchar primary key, vec float[{DIMS}]")
    _table(con, "review_term_vectors", pd.DataFrame({"term": list(vocab), "vec": list(term_rows)}),
           f"term varchar primary key, vec float[{DIMS}]")
    con.execute("""create table review_index_info as select * from (values (?, ?, ?, ?, ?, ?, ?)) t(
                   passages, terms, postings, avg_doc_len, lsa_dims, lsa_vocab, lsa_explained_variance)""",
                [n, len(df), len(postings), sum(len(t) for t in tokens) / n, DIMS, len(vocab),
                 float(svd.explained_variance_ratio_.sum())])
    return {"review_passages": n, "review_terms": len(df), "review_postings": len(postings)}
