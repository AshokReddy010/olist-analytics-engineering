"""Review search: the tokenizer, the four ranking methods and the /api/reviews/ask endpoint, against the real serving
database (skipped when it has not been built)."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from api import review_search
from api.main import create_app
from api.settings import ROOT, Settings
from api.text import terms

REAL = ROOT / "serving" / "olist_serving.duckdb"
needs_db = pytest.mark.skipif(not REAL.exists(), reason="serving database not built")


def test_terms_stem_drop_function_words_and_keep_negations():
    assert terms("O produto ATRASOU, atrasado e atraso") == ["produt", "atras", "atras", "atras"]
    assert terms("Não recebi") == terms("nao recebi") == ["nao", "receb"]
    assert terms("Ótimo, chegou rápido") == terms("otimo chegou rapido")
    assert terms("de e o 123") == []
    assert terms(None) == []


@pytest.fixture(scope="module")
def c():
    with TestClient(create_app(Settings(serving_db=REAL))) as client:
        yield client


def ask(c, **params):
    r = c.get("/api/reviews/ask", params=params)
    assert r.status_code == 200, r.text[:300]
    return r.json()


@needs_db
def test_ask_returns_cited_passages_about_the_question(c):
    body = ask(c, q="o relógio parou de funcionar", limit=5)
    assert body["method"] == "bm25" and len(body["passages"]) == 5
    assert [p["rank"] for p in body["passages"]] == [1, 2, 3, 4, 5]
    assert all(p["review_id"] and p["order_id"] for p in body["passages"])
    assert sum("rel" in p["text"].lower() for p in body["passages"]) >= 4
    assert body["evidence"]["passages"] == 50


@needs_db
def test_complaints_rank_low_scores_and_late_orders(c):
    ev = ask(c, q="o produto não chegou")["evidence"]
    assert ev["avg_score"] < 2 and ev["negative_share"] > 0.8 and ev["late_share"] > 0.5


@needs_db
@pytest.mark.parametrize("method", review_search.METHODS)
def test_every_method_answers_and_filters_apply(c, method):
    body = ask(c, q="entrega atrasada", method=method, negative_only=True, state="sp", limit=10)
    assert body["passages"], method
    assert all(p["customer_state"] == "SP" and p["review_score"] <= 2 for p in body["passages"])


@needs_db
def test_nothing_to_search_and_bad_input(c):
    body = ask(c, q="de e o")
    assert body["passages"] == [] and body["evidence"]["passages"] == 0 and body["evidence"]["avg_score"] is None
    assert c.get("/api/reviews/ask", params={"q": "x"}).status_code == 422
    assert c.get("/api/reviews/ask", params={"q": "relogio", "method": "magic"}).status_code == 422


@needs_db
def test_served_passages_carry_no_personal_data(c):
    db = c.app.state.db
    left = db.one(r"""select count(*) n from review_passages
                      where regexp_matches(passage_text, '[0-9]{6,}|@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|https?://')""")
    assert left["n"] == 0
    assert db.one("select count(*) n from review_passages where passage_text like '%[phone]%'")["n"] >= 1
