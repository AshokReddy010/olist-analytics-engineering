"""Integration tests for every endpoint, against the real serving database (skipped when it has not been built).

Besides shapes and status codes, these check that the numbers hold together: the operational queries reconcile to
the semantic layer, filters narrow results, sorting sorts, shares add to one and the models behave sensibly.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from api.settings import ROOT, Settings

REAL = ROOT / "serving" / "olist_serving.duckdb"
pytestmark = pytest.mark.skipif(not REAL.exists(), reason="serving database not built")


@pytest.fixture(scope="module")
def c():
    with TestClient(create_app(Settings(serving_db=REAL))) as client:
        yield client


def ok(c, path, **params):
    r = c.get(path, params=params)
    assert r.status_code == 200, (path, r.status_code, r.text[:300])
    return r.json()


# ---------- overview and sales ----------
def test_overview_revenue_reconciles_to_the_semantic_layer(c):
    kpis = {k["key"]: k for k in ok(c, "/api/overview/kpis")["kpis"]}
    monthly = ok(c, "/api/metrics/revenue/values", grain="month")["series"][0]["points"]
    assert kpis["revenue"]["value"] == pytest.approx(sum(p["value"] for p in monthly), rel=1e-9)
    orders = ok(c, "/api/metrics/orders/values", grain="month")["series"][0]["points"]
    assert kpis["orders"]["value"] == pytest.approx(sum(p["value"] for p in orders))


def test_kpis_compare_with_the_previous_period_and_filters_narrow(c):
    body = ok(c, "/api/overview/kpis", start="2018-01-01", end="2018-06-30")
    assert body["previous_end"] == "2017-12-31"
    k = {x["key"]: x for x in body["kpis"]}
    assert k["revenue"]["change"] > 0 and k["late_rate"]["better"] == "down"
    sp = {x["key"]: x for x in ok(c, "/api/overview/kpis", state="SP")["kpis"]}
    assert sp["orders"]["value"] < k["orders"]["value"] * 4 and sp["orders"]["value"] > 0


def test_trend_and_alerts(c):
    trend = ok(c, "/api/overview/trend")
    assert len(trend) == 20 and trend[0]["period"] == "2017-01-01"
    alerts = ok(c, "/api/overview/alerts")
    assert any("fail two or more standards" in a["title"] for a in alerts)
    empty = ok(c, "/api/overview/alerts", state="AC", category="air_conditioning", payment_type="credit_card")
    assert all("sellers" not in a["title"] for a in empty)


def test_sales_timeseries_breakdown_and_compare(c):
    ts = ok(c, "/api/sales/timeseries", grain="quarter", by="state", top=3)
    assert {p["group"] for p in ts} == {"SP", "RJ", "MG", "other"}
    br = ok(c, "/api/sales/breakdown", by="payment_type")
    assert br[0]["group"] == "credit_card" and sum(b["share"] for b in br) == pytest.approx(1, abs=1e-9)
    cmp = ok(c, "/api/sales/compare", a_start="2017-01-01", a_end="2017-06-30", b_start="2018-01-01",
             b_end="2018-06-30")
    assert cmp["b"]["revenue"] > cmp["a"]["revenue"] and len(cmp["by_category"]) == 10
    assert c.get("/api/sales/compare", params={"a_start": "2018-01-01", "a_end": "2017-01-01",
                                               "b_start": "2018-01-01", "b_end": "2018-02-01"}).status_code == 422


# ---------- orders ----------
def test_order_search_filters_sorts_and_pages(c):
    page = ok(c, "/api/orders", late_only="true", sort="value", order="desc", limit=10)
    assert page["total"] > 1000 and all(o["is_late"] for o in page["items"])
    values = [o["order_value"] for o in page["items"]]
    assert values == sorted(values, reverse=True)
    nxt = ok(c, "/api/orders", late_only="true", sort="value", order="desc", limit=10, offset=10)
    assert nxt["items"][0]["order_value"] <= values[-1]
    one = ok(c, "/api/orders", q=page["items"][0]["order_id"][:10])
    assert one["items"][0]["order_id"] == page["items"][0]["order_id"]
    assert c.get("/api/orders", params={"q": "not-hex"}).status_code == 422


def test_order_detail_timeline_items_and_review(c):
    oid = ok(c, "/api/orders", review=1, status="delivered", limit=1)["items"][0]["order_id"]
    d = ok(c, f"/api/orders/{oid}")
    assert d["timeline"][0]["step"] == "Purchased" and d["items"]
    assert d["review"]["review_score"] == 1
    assert c.get(f"/api/orders/{'0' * 32}").status_code == 404


# ---------- customers ----------
def test_segments_cover_every_customer_with_an_order(c):
    segs = ok(c, "/api/customers/segments")
    assert segs[0]["segment"] == "Champions" and all(s["action"] for s in segs)
    assert sum(s["share"] for s in segs) == pytest.approx(1)
    assert sum(s["customers"] for s in segs) > 90_000


def test_cohorts_new_vs_returning_and_customer(c):
    cells = ok(c, "/api/customers/cohorts")
    assert all(0 <= x["retention_rate"] <= 1 for x in cells)
    nvr = ok(c, "/api/customers/new-vs-returning")
    assert all(m["new_customers"] > m["returning_customers"] for m in nvr)
    oid = ok(c, "/api/orders", limit=1)["items"][0]["order_id"]
    cust = ok(c, f"/api/orders/{oid}")["order"]["customer_unique_id"]
    detail = ok(c, f"/api/customers/{cust}")
    assert any(o["order_id"] == oid for o in detail["orders"])


# ---------- products ----------
def test_categories_sort_and_detail(c):
    cats = ok(c, "/api/categories", sort="review", order="asc", min_orders=300)
    reviews = [x["avg_review"] for x in cats]
    assert reviews == sorted(reviews)
    top = ok(c, "/api/categories")[0]
    d = ok(c, f"/api/categories/{top['category']}")
    assert d["category"]["revenue"] == pytest.approx(top["revenue"]) and len(d["top_products"]) == 10
    assert c.get("/api/categories/no_such_category").status_code == 404
    pid = d["top_products"][0]["product_id"]
    assert ok(c, f"/api/products/{pid}")["sales"]["units"] >= 1


# ---------- sellers ----------
def test_scorecard_filters_and_standards(c):
    page = ok(c, "/api/sellers/scorecard", standing="at risk", sort="late_shipment", order="desc", limit=5)
    assert page["total"] == page["standings"]["at risk"]
    assert all(r["standing"] == "at risk" for r in page["items"])
    assert page["standards"]["late_shipment_rate"] == 0.05
    sid = page["items"][0]["seller_id"]
    d = ok(c, f"/api/sellers/{sid}")
    assert d["seller"]["seller_id"] == sid and d["monthly"] and d["history"]
    other = ok(c, "/api/sellers/scorecard", limit=1)["items"][0]["seller_id"]
    assert len(ok(c, "/api/sellers/compare", ids=f"{sid},{other}")) == 2
    assert c.get("/api/sellers/compare", params={"ids": sid}).status_code == 422


# ---------- delivery ----------
def test_delivery_states_routes_promise_and_stages(c):
    states = ok(c, "/api/delivery/states")
    assert states[0]["state"] == "SP"
    sp, far = states[0], max(states, key=lambda s: s["avg_days"])
    assert far["avg_days"] > 2 * sp["avg_days"]
    routes = ok(c, "/api/delivery/routes", min_orders=100)
    assert all(r["orders"] >= 100 for r in routes)
    promise = ok(c, "/api/delivery/promise")
    assert sum(b["share"] for b in promise) == pytest.approx(1)
    stages = ok(c, "/api/delivery/stages")
    assert all(s["transit"] > s["approve"] for s in stages)


# ---------- reviews ----------
def test_review_summary_and_search(c):
    s = ok(c, "/api/reviews/summary")
    assert sum(d["reviews"] for d in s["distribution"]) == s["reviews"]
    early, very_late = s["by_delay"][0], s["by_delay"][-1]
    assert early["avg_score"] > very_late["avg_score"] + 1
    hits = ok(c, "/api/reviews", q="atraso", limit=5)
    assert hits["total"] > 50 and all("atraso" in ((r["comment_message"] or "") + (r["comment_title"] or "")).lower()
                                      for r in hits["items"])


# ---------- funnel and lead scoring ----------
def test_lead_scoring_is_served_and_ranks_channels(c):
    opts = ok(c, "/api/lead-score/options")
    assert opts["model"]["auc"] == pytest.approx(0.69, abs=0.01) and "paid_search" in opts["origins"]
    assert len(opts["deciles"]) == 10 and opts["deciles"][0]["close_rate"] > opts["deciles"][-1]["close_rate"]
    page = opts["landing_pages"][0]
    good = c.post("/api/lead-score", json={"origin": "paid_search", "landing_page_id": page, "weekday": "Tuesday"})
    bad = c.post("/api/lead-score", json={"origin": "email", "landing_page_id": page, "weekday": "Tuesday"})
    assert good.status_code == 200 and bad.status_code == 200
    assert good.json()["score"] > bad.json()["score"]
    assert 1 <= good.json()["decile"] <= 10 and len(good.json()["contributions"]) == 3
    assert c.post("/api/lead-score", json={"origin": "pigeon", "landing_page_id": page,
                                          "weekday": "Monday"}).status_code == 422
    assert c.post("/api/lead-score", json={"origin": "email", "landing_page_id": page}).status_code == 422
    assert ok(c, "/api/funnel")[0]["origin"] == "organic_search"
    assert ok(c, "/api/funnel/segments")[0]["signed"] > 0


# ---------- forecast and what-if ----------
def test_forecast_and_whatif(c):
    f = ok(c, "/api/forecast/revenue")
    future = [p for p in f["points"] if p["forecast"] is not None]
    assert len(future) == 6 and all(p["low"] <= p["forecast"] <= p["high"] for p in future)
    assert 0 < f["method"]["holdout_mape"] < 0.5
    earlier, later = ok(c, "/api/whatif/delivery", shift_days=-3), ok(c, "/api/whatif/delivery", shift_days=3)
    assert earlier["scenario_avg_review"] > earlier["baseline_avg_review"] > later["scenario_avg_review"]
    assert later["scenario_late_rate"] > later["baseline_late_rate"]
    assert c.get("/api/whatif/delivery", params={"shift_days": 99}).status_code == 422


# ---------- quality, catalog, search ----------
def test_quality_catalog_and_lineage(c):
    q = ok(c, "/api/quality/tests")
    assert q["total"] > 100 and q["by_status"].get("warn") == 3 and "fail" not in q["by_status"]
    assert q["by_kind"].get("unit") == 4
    models = ok(c, "/api/catalog/models")
    assert any(m["name"] == "dim_sellers_history" for m in models)
    lin = ok(c, "/api/catalog/lineage")
    assert {"parent": "snap_sellers", "child": "dim_sellers_history"} in lin["edges"]


def test_global_search(c):
    assert ok(c, "/api/search", q="rj")[0]["type"] == "state"
    oid = ok(c, "/api/orders", limit=1)["items"][0]["order_id"]
    assert any(r["type"] == "order" and r["id"] == oid for r in ok(c, "/api/search", q=oid[:8]))
    assert any(r["type"] == "metric" for r in ok(c, "/api/search", q="revenue"))
    assert c.get("/api/search", params={"q": "x"}).status_code == 422


def test_every_get_endpoint_answers_quickly(c):
    import time
    paths = ["/api/overview/kpis", "/api/overview/trend", "/api/overview/alerts", "/api/sales/timeseries",
             "/api/sales/breakdown", "/api/orders", "/api/customers/segments", "/api/customers/cohorts",
             "/api/customers/new-vs-returning", "/api/categories", "/api/sellers/scorecard", "/api/delivery/states",
             "/api/delivery/routes", "/api/delivery/promise", "/api/delivery/stages", "/api/reviews/summary",
             "/api/reviews", "/api/forecast/revenue", "/api/quality/tests", "/api/catalog/models"]
    for p in paths:
        t = time.perf_counter()
        ok(c, p)
        assert time.perf_counter() - t < 2.0, p


def test_kpis_say_when_there_is_no_fair_comparison(c):
    full = ok(c, "/api/overview/kpis")
    assert full["comparable"] is False and all(k["change"] is None for k in full["kpis"])
    half = ok(c, "/api/overview/kpis", start="2018-01-01", end="2018-06-30")
    assert half["comparable"] is True


def test_split_series_add_up_to_the_total(c):
    total = sum(p["revenue"] for p in ok(c, "/api/sales/timeseries", grain="quarter"))
    by_state = ok(c, "/api/sales/timeseries", grain="quarter", by="state", top=3)
    assert "other" in {p["group"] for p in by_state}
    assert sum(p["revenue"] for p in by_state) == pytest.approx(total)


def test_every_filter_value_works_on_every_filtered_endpoint(c):
    """Every state, category and payment type, on every endpoint that takes the global filters."""
    import json

    from api.settings import ROOT as root
    spec = json.loads((root / "web" / "openapi.json").read_text())
    paths = [p for p, v in spec["paths"].items() if "get" in v and "{" not in p
             and any(x["name"] == "state" for x in v["get"].get("parameters", []))]
    states = [s["state"] for s in ok(c, "/api/delivery/states")]
    cats = [x["category"] for x in ok(c, "/api/categories", min_orders=1)]
    filters = ([{"state": s} for s in states] + [{"category": k} for k in cats]
               + [{"payment_type": p} for p in ("credit_card", "boleto", "voucher", "debit_card")]
               + [{"state": "SP", "category": "bed_bath_table", "payment_type": "boleto", "start": "2018-01-01"}])
    assert len(paths) >= 15 and len(states) == 27
    required = {p: {x["name"]: "entrega atrasada" for x in spec["paths"][p]["get"]["parameters"]
                    if x.get("required") and x["in"] == "query"} for p in paths}   # review search needs a question
    failures = [(p, f, r.status_code) for f in filters for p in paths
                if (r := c.get(p, params={**required[p], **f})).status_code != 200]
    assert failures == []


def test_a_reversed_date_range_is_rejected_with_a_clear_message(c):
    r = c.get("/api/overview/kpis", params={"start": "2018-06-01", "end": "2017-01-01"})
    assert r.status_code == 422 and "start must be on or before end" in r.text
