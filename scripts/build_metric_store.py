"""Build the serving database the API reads: serving/olist_serving.duckdb.

The semantic layer (models/semantic/*.yml, MetricFlow) is the single definition of every metric. This script asks
MetricFlow for each metric at each time grain, with and without each allowed breakdown, and stores the answers in a
long table (metric_values). It also stores each metric's definition and the SQL MetricFlow generates for it
(metric_definitions), and copies the few marts the API serves directly (seller history, funnel by origin).

Why pre-compute instead of querying MetricFlow per request: the API container then needs no dbt project, no
warehouse and no MetricFlow, starts in under a second and answers from a few-MB file. The cost is that only the
combinations listed in PLAN are available; adding one is a one-line change here.

Run after `dbt build`:  python scripts/build_metric_store.py
"""
from __future__ import annotations

import csv
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parents[1]
WAREHOUSE = ROOT / "olist.duckdb"
SERVING = ROOT / "serving" / "olist_serving.duckdb"
GRAINS = ("month", "quarter", "year")

# (semantic model, metrics, allowed breakdowns, first day, last day). Dates cover complete months only.
PLAN = [
    ("orders",
     ["revenue", "orders", "customers_ordering", "average_order_value", "late_delivery_rate",
      "average_review_score", "cumulative_revenue"],
     ["order__customer_state", "order__main_payment_type"],
     "2017-01-01", "2018-08-31"),
    ("leads",
     ["leads", "closed_leads", "lead_close_rate", "seller_activation_rate", "average_days_to_close"],
     ["lead__origin", "lead__business_segment"],
     "2017-06-01", "2018-05-31"),
]
MONTH_ONLY = {"orders": ["revenue_growth_mom"]}      # period-over-period metrics make sense at the month grain only
ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


def mf(*args: str) -> str:
    """Run the MetricFlow CLI from the project folder and return its stdout (raises with its output on failure)."""
    env = dict(os.environ, DBT_SEND_ANONYMOUS_USAGE_STATS="False")
    p = subprocess.run(["mf", *args], cwd=ROOT, env=env, capture_output=True, text=True, timeout=600)
    if p.returncode != 0:
        raise RuntimeError(f"mf {' '.join(args)} failed:\n{p.stdout[-2000:]}\n{p.stderr[-2000:]}")
    return p.stdout


def query(metrics: list[str], group_by: list[str], start: str, end: str) -> list[dict]:
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "q.csv"
        mf("query", "--metrics", ",".join(metrics), "--group-by", ",".join(group_by),
           "--start-time", start, "--end-time", end, "--csv", str(out))
        with open(out, newline="", encoding="utf-8") as fh:
            return list(csv.DictReader(fh))


def explain(metric: str) -> str:
    """The SQL MetricFlow generates for the metric by month, without the CLI's banner and spinner."""
    text = ANSI.sub("", mf("query", "--metrics", metric, "--group-by", "metric_time__month", "--explain"))
    i = text.find("SELECT")
    return text[i:].strip() if i >= 0 else text.strip()


def definitions() -> list[dict]:
    """Name, label, description and type of every metric, from dbt's semantic manifest."""
    sm = json.loads((ROOT / "target" / "semantic_manifest.json").read_text(encoding="utf-8"))
    owner = {}
    for model, metrics, *_ in PLAN:
        for m in metrics + MONTH_ONLY.get(model, []):
            owner[m] = model
    out = []
    for m in sm["metrics"]:
        if m["name"] in owner:
            out.append({"name": m["name"], "label": m.get("label") or m["name"],
                        "description": (m.get("description") or "").strip(), "type": m["type"],
                        "semantic_model": owner[m["name"]]})
    return out


def long_rows(rows: list[dict], metrics: list[str], grain: str, dim: str | None) -> list[tuple]:
    out = []
    for r in rows:
        period = r[f"metric_time__{grain}"][:10]
        value_of_dim = (r.get(dim) or "(none)") if dim else ""
        for m in metrics:
            v = r.get(m)
            out.append((m, grain, dim.split("__", 1)[1] if dim else "", value_of_dim, period,
                        float(v) if v not in (None, "") else None))
    return out


def build() -> dict:
    if not WAREHOUSE.exists():
        sys.exit("olist.duckdb not found: run `dbt build` (or scripts/replay_history.sh) first")
    started = time.time()
    values = []
    for model, metrics, dims, start, end in PLAN:
        for grain in GRAINS:
            ms = metrics + (MONTH_ONLY.get(model, []) if grain == "month" else [])
            values += long_rows(query(ms, [f"metric_time__{grain}"], start, end), ms, grain, None)
            for dim in dims:
                values += long_rows(query(ms, [f"metric_time__{grain}", dim], start, end), ms, grain, dim)
    defs = definitions()
    for d in defs:
        d["sql"] = explain(d["name"])

    SERVING.parent.mkdir(parents=True, exist_ok=True)
    tmp = SERVING.with_suffix(".building.duckdb")
    tmp.unlink(missing_ok=True)
    con = duckdb.connect(str(tmp))
    con.execute("""create table metric_values (metric varchar not null, grain varchar not null,
                   dimension varchar not null, dimension_value varchar not null, period date not null,
                   value double)""")
    con.executemany("insert into metric_values values (?, ?, ?, ?, ?, ?)", values)
    con.execute("""create table metric_definitions (name varchar primary key, label varchar, description varchar,
                   type varchar, semantic_model varchar, sql varchar)""")
    con.executemany("insert into metric_definitions values (?, ?, ?, ?, ?, ?)",
                    [(d["name"], d["label"], d["description"], d["type"], d["semantic_model"], d["sql"])
                     for d in defs])
    con.execute(f"attach '{WAREHOUSE}' as wh (read_only)")
    con.execute("create table seller_history as select seller_sk, seller_id, seller_city, seller_state, valid_from,"
                " valid_to, is_current, version from wh.dim_sellers_history")
    con.execute("create table sellers as select seller_id, seller_city, seller_state, came_from_funnel,"
                " business_segment, order_count, revenue from wh.dim_sellers")
    con.execute("create table funnel_by_origin as select * from wh.mart_funnel_by_origin")
    con.execute("create index metric_values_lookup on metric_values (metric, grain, dimension)")
    sys.path.insert(0, str(ROOT / "scripts"))
    import serving_tables
    tables = serving_tables.build_all(con)
    info = {"built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "metric_values": len(values),
            "metrics": len(defs), "seconds": round(time.time() - started, 1), **tables}
    con.execute("create table build_info as select * from (values (?, ?, ?)) t(built_at, metric_values, metrics)",
                [info["built_at"], info["metric_values"], info["metrics"]])
    con.execute("detach wh")
    con.close()
    tmp.replace(SERVING)              # atomic swap: a running API never sees a half-built file
    return info


if __name__ == "__main__":
    print(json.dumps(build()))
