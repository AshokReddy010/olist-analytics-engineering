"""Checks against the real serving database (skipped when it has not been built): the numbers the API serves
must match the marts and the published findings."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from api.settings import ROOT, Settings

REAL = ROOT / "serving" / "olist_serving.duckdb"
pytestmark = pytest.mark.skipif(not REAL.exists(), reason="serving database not built")


@pytest.fixture(scope="module")
def real():
    with TestClient(create_app(Settings(serving_db=REAL))) as c:
        yield c


def test_every_metric_has_monthly_values(real):
    for m in real.get("/api/metrics").json():
        v = real.get(f"/api/metrics/{m['name']}/values", params={"grain": "month"}).json()
        assert v["series"] and len(v["series"][0]["points"]) >= 10, m["name"]


def test_close_rates_match_the_readme(real):
    v = real.get("/api/metrics/lead_close_rate/values",
                 params={"grain": "year", "dimension": "origin", "values": "paid_search,unknown"}).json()
    totals = {s["dimension_value"]: s for s in v["series"]}
    assert set(totals) == {"paid_search", "unknown"}
    f = {r["origin"]: r for r in real.get("/api/funnel").json()}
    assert f["paid_search"]["lead_to_close_rate"] == pytest.approx(0.123, abs=0.001)
    assert f["unknown"]["lead_to_close_rate"] == pytest.approx(0.1665, abs=0.001)


def test_cumulative_revenue_only_grows(real):
    pts = real.get("/api/metrics/cumulative_revenue/values").json()["series"][0]["points"]
    vals = [p["value"] for p in pts]
    assert vals == sorted(vals) and vals[-1] > 10_000_000
