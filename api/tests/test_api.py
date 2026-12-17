"""Contract tests for the public API: status codes, shapes, filtering, validation and headers."""
from __future__ import annotations

from .conftest import MOVER, SELLER


def test_health_reports_the_build(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok" and body["metrics"] == 1 and body["built_at"].startswith("2026-12-17")
    assert "x-request-id" in r.headers and r.headers["server-timing"].startswith("app;dur=")


def test_metrics_list_and_detail(client):
    assert sorted(m["name"] for m in client.get("/api/metrics").json()) == ["late_rate", "revenue"]
    d = client.get("/api/metrics/revenue").json()
    assert d["grains"] == ["month", "quarter"]
    assert set(d["dimensions"]) == {"customer_state"} and "SP" in d["dimensions"]["customer_state"]
    assert d["sql"] == "SELECT 1"


def test_unknown_metric_is_404(client):
    r = client.get("/api/metrics/nope")
    assert r.status_code == 404 and "unknown metric" in r.json()["detail"]
    assert client.get("/api/metrics/nope/values").status_code == 404


def test_values_total_by_month(client):
    v = client.get("/api/metrics/revenue/values", params={"grain": "month"}).json()
    assert len(v["series"]) == 1 and v["series"][0]["dimension_value"] == ""
    assert [p["value"] for p in v["series"][0]["points"]] == [100.0, 150.0, 120.0]


def test_values_date_filter(client):
    v = client.get("/api/metrics/revenue/values", params={"start": "2018-02-01", "end": "2018-02-28"}).json()
    assert [p["period"] for p in v["series"][0]["points"]] == ["2018-02-01"]


def test_breakdown_keeps_the_eight_largest_by_default(client):
    v = client.get("/api/metrics/revenue/values", params={"dimension": "customer_state"}).json()
    names = [s["dimension_value"] for s in v["series"]]
    assert len(names) == 8 and names[0] == "SP" and "ES" not in names


def test_breakdown_with_chosen_values(client):
    v = client.get("/api/metrics/revenue/values", params={"dimension": "customer_state", "values": "RJ,ES"}).json()
    assert sorted(s["dimension_value"] for s in v["series"]) == ["ES", "RJ"]


def test_unknown_breakdown_and_bad_grain(client):
    assert client.get("/api/metrics/revenue/values", params={"dimension": "planet"}).status_code == 404
    assert client.get("/api/metrics/revenue/values", params={"grain": "week"}).status_code == 422


def test_seller_history_scd2(client):
    h = client.get(f"/api/sellers/{MOVER}/history").json()
    assert [v["seller_state"] for v in h["versions"]] == ["SP", "PR"]
    assert [v["is_current"] for v in h["versions"]] == [False, True]
    assert h["versions"][0]["valid_to"] == h["versions"][1]["valid_from"]


def test_seller_validation_and_404(client):
    assert client.get("/api/sellers/not-an-id/history").status_code == 422
    assert client.get(f"/api/sellers/{'b' * 32}/history").status_code == 404
    assert client.get(f"/api/sellers/{SELLER}/history").json()["order_count"] == 3


def test_changed_sellers_paginates(client):
    p = client.get("/api/sellers/changed", params={"limit": 1}).json()
    assert p["total"] == 1 and p["items"][0] == {"seller_id": MOVER, "versions": 2, "current_state": "PR",
                                                 "first_state": "SP"}
    assert client.get("/api/sellers/changed", params={"limit": 1000}).status_code == 422


def test_funnel_and_caching_headers(client):
    r = client.get("/api/funnel")
    assert r.json()[0]["origin"] == "paid_search"
    assert r.headers["cache-control"] == "public, max-age=300"


def test_the_web_app_is_served_from_the_root_and_the_api_still_wins(serving_db, tmp_path):
    from fastapi.testclient import TestClient

    from api.main import create_app
    from api.settings import Settings

    (tmp_path / "index.html").write_text("<title>Olist Marketplace Intelligence</title>")
    with TestClient(create_app(Settings(serving_db=serving_db, static_dir=tmp_path))) as c:
        r = c.get("/")
        assert r.status_code == 200 and "Olist Marketplace Intelligence" in r.text
        assert c.get("/api/health").json()["status"] == "ok"
        assert c.get("/api/no-such-endpoint").status_code == 404


def test_breakdown_of_a_rate_ranks_groups_by_volume_not_by_the_rate(client):
    # in the fixture, "late_rate" is highest in the smallest states; the chart must still show the biggest states
    v = client.get("/api/metrics/late_rate/values", params={"dimension": "customer_state"}).json()
    names = [s["dimension_value"] for s in v["series"]]
    assert names[0] == "SP" and "DF" not in names
