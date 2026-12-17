"""A small serving database built in a temp folder, so the API tests need no dbt build."""
from __future__ import annotations

import duckdb
import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from api.settings import Settings

SELLER = "0" * 31 + "1"
MOVER = "a" * 32


@pytest.fixture(scope="session")
def serving_db(tmp_path_factory):
    path = tmp_path_factory.mktemp("serving") / "test.duckdb"
    con = duckdb.connect(str(path))
    con.execute("create table metric_values (metric varchar, grain varchar, dimension varchar, "
                "dimension_value varchar, period date, value double)")
    rows = []
    for month, v in (("2018-01-01", 100.0), ("2018-02-01", 150.0), ("2018-03-01", 120.0)):
        rows.append(("revenue", "month", "", "", month, v))
        for i, state in enumerate(["SP", "RJ", "MG", "PR", "RS", "SC", "BA", "GO", "ES", "DF"]):
            rows.append(("revenue", "month", "customer_state", state, month, v / (i + 1)))
    rows.append(("revenue", "quarter", "", "", "2018-01-01", 370.0))
    for i, state in enumerate(["SP", "RJ", "MG", "PR", "RS", "SC", "BA", "GO", "ES", "DF"]):
        rows.append(("orders", "month", "customer_state", state, "2018-01-01", 1000.0 / (i + 1)))
        rows.append(("late_rate", "month", "customer_state", state, "2018-01-01", 0.01 * (i + 1)))
    con.executemany("insert into metric_values values (?, ?, ?, ?, ?, ?)", rows)
    con.execute("create table metric_definitions (name varchar, label varchar, description varchar, type varchar, "
                "semantic_model varchar, sql varchar)")
    con.execute("insert into metric_definitions values ('revenue', 'Revenue (BRL)', 'Items plus freight.', "
                "'simple', 'orders', 'SELECT 1'), ('late_rate', 'Late rate', 'Late share.', 'ratio', 'orders', "
                "'SELECT 2')")
    con.execute("create table seller_history as select * from (values "
                f"('sk1', '{SELLER}', 'campinas', 'SP', timestamp '1900-01-01', timestamp '9999-12-31', true, 1),"
                f"('sk2', '{MOVER}', 'santos', 'SP', timestamp '1900-01-01', timestamp '2017-06-01', false, 1),"
                f"('sk3', '{MOVER}', 'curitiba', 'PR', timestamp '2017-06-01', timestamp '9999-12-31', true, 2)"
                ") t(seller_sk, seller_id, seller_city, seller_state, valid_from, valid_to, is_current, version)")
    con.execute("create table sellers as select * from (values "
                f"('{SELLER}', 'campinas', 'SP', false, null, 3, 120.5),"
                f"('{MOVER}', 'curitiba', 'PR', true, 'pet', 9, 900.0)"
                ") t(seller_id, seller_city, seller_state, came_from_funnel, business_segment, order_count, revenue)")
    con.execute("create table funnel_by_origin as select * from (values "
                "('paid_search', 1586, 195, 90, 0.123, 0.46, 13.0, 50000.0)) t(origin, leads, closed_deals, "
                "activated_sellers, lead_to_close_rate, close_to_activation_rate, median_days_to_close, "
                "revenue_from_channel)")
    con.execute("create table build_info as select '2026-12-17T00:00:00Z' built_at, 34 metric_values, 1 metrics")
    from api.db import ServingDB
    have = {r[0] for r in con.execute("select table_name from information_schema.tables").fetchall()}
    for name in sorted(ServingDB.REQUIRED - have):       # tables the old contract tests do not use
        con.execute(f"create table {name} (placeholder integer)")
    con.close()
    return path


@pytest.fixture(scope="session")
def client(serving_db):
    with TestClient(create_app(Settings(serving_db=serving_db))) as c:
        yield c
