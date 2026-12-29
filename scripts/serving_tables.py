"""The operational tables of the serving database (everything besides the pre-computed metrics).

Called by build_metric_store.py with a connection to the new serving file and the warehouse attached as `wh`.
Each function writes one or a few tables and returns a short summary for the build log. Nothing here invents data:
every table is a copy or an aggregate of a tested mart, or a model trained on the marts (lead scoring, forecast)
with its evaluation stored next to it.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import duckdb
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
FIRST, LAST = "2017-01-01", "2018-08-31"        # complete months only, as in the metric store


def copy_facts(con: duckdb.DuckDBPyConnection) -> dict:
    """Orders, items, customers, sellers, products and reviews, with only the columns the API reads."""
    con.execute("""
        create table orders as
        select order_id, customer_unique_id, customer_city, customer_state, order_status, is_delivered, is_cancelled,
               purchased_at, purchase_date, approved_at, shipped_at, delivered_at, estimated_delivery_date,
               days_to_deliver, days_to_approve, days_to_carrier, days_in_transit, delivery_delta_days, is_late,
               item_count, seller_count, items_value, freight_value, order_value, payment_total, main_payment_type,
               max_installments, review_score, customer_order_number, is_first_order
        from wh.fct_orders""")
    con.execute("""
        create table order_items as
        select i.order_id, i.order_item_number, i.product_id, i.category_name, i.seller_id, i.seller_state_at_sale,
               i.customer_unique_id, i.purchase_date, i.order_status, i.is_cancelled, i.item_price, i.freight_value,
               s.shipping_limit_at, s.is_shipped_late
        from wh.fct_order_items i
        left join wh.int_order_item_shipping s using (order_id, order_item_number)""")
    con.execute("""
        create table customers as
        select c.customer_unique_id, c.customer_state, c.customer_city, c.first_order_at, c.last_order_at,
               c.cohort_month, c.order_count, c.cancelled_order_count, c.lifetime_value, c.avg_review_score,
               c.is_repeat_customer, r.recency_days, r.r_score, r.f_score, r.m_score, r.segment
        from wh.dim_customers c left join wh.mart_customer_rfm r using (customer_unique_id)""")
    con.execute("create table seller_scorecard as select * exclude (_built_at, _dbt_invocation_id) "
                "from wh.mart_seller_scorecard")
    con.execute("create table products as select product_id, category_name, category_name_pt, photo_count, "
                "weight_g, length_cm, height_cm, width_cm from wh.dim_products")
    con.execute("""
        create table reviews as
        select review_id, order_id, review_score, comment_title, comment_message, has_comment, review_created_date,
               purchase_month, customer_state, is_late, delivery_delta_days, is_negative
        from wh.fct_reviews""")
    con.execute("create table cohort_retention as select * from wh.mart_cohort_retention")
    con.execute("create table lead_funnel as select * from wh.fct_lead_funnel")
    for t, cols in {"orders": "order_id", "order_items": "order_id", "customers": "customer_unique_id",
                    "reviews": "order_id", "products": "product_id"}.items():
        con.execute(f"create index {t}_key on {t} ({cols})")
    return {t: con.execute(f"select count(*) from {t}").fetchone()[0]
            for t in ("orders", "order_items", "customers", "seller_scorecard", "products", "reviews")}


def delivery_review_curve(con: duckdb.DuckDBPyConnection) -> dict:
    """Average review by how early or late an order arrived: the basis of the what-if simulator."""
    con.execute(f"""
        create table delivery_review_curve as
        with o as (
            select greatest(-20, least(20, delivery_delta_days)) as delta, review_score
            from orders
            where is_delivered and delivered_at is not null and review_score is not null
              and purchase_date between '{FIRST}' and '{LAST}'
        )
        select delta as delivery_delta_days, count(*) as orders, avg(review_score) as avg_review_score,
               avg(case when review_score <= 2 then 1.0 else 0 end) as negative_share
        from o group by 1 order by 1""")
    return {"delivery_review_curve": con.execute("select count(*) from delivery_review_curve").fetchone()[0]}


def lead_model(con: duckdb.DuckDBPyConnection) -> dict:
    """Train the lead-scoring logistic regression as scripts/lead_scoring.py does (time-based split, earliest 75%
    to train), then store what the API needs to score a lead without scikit-learn: the intercept, one weight per
    feature value, and the close rate of each score decile in the test period (scores are ranks, not probabilities,
    because the model is trained with balanced class weights)."""
    import pandas as pd
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import roc_auc_score
    from sklearn.preprocessing import OneHotEncoder

    leads = con.execute("select lead_id, first_contact_date, origin, landing_page_id, is_closed from lead_funnel "
                        "order by first_contact_date, lead_id").df()
    leads["first_contact_date"] = pd.to_datetime(leads["first_contact_date"])
    leads["contact_weekday"] = leads["first_contact_date"].dt.day_name()
    leads["target"] = leads["is_closed"].astype(int)
    split = int(len(leads) * 0.75)
    train, test = leads.iloc[:split].copy(), leads.iloc[split:].copy()
    top_pages = list(train["landing_page_id"].value_counts().head(20).index)
    for part in (train, test):
        part["landing_page_group"] = part["landing_page_id"].where(part["landing_page_id"].isin(top_pages), "other")
    features = ["origin", "landing_page_group", "contact_weekday"]
    enc = OneHotEncoder(handle_unknown="ignore").fit(train[features])
    clf = LogisticRegression(max_iter=1000, class_weight="balanced").fit(enc.transform(train[features]),
                                                                         train["target"])
    test["score"] = clf.predict_proba(enc.transform(test[features]))[:, 1]
    auc = roc_auc_score(test["target"], test["score"])
    test["decile"] = pd.qcut(test["score"].rank(method="first", ascending=False), 10, labels=range(1, 11)).astype(int)
    deciles = test.groupby("decile").agg(min_score=("score", "min"), max_score=("score", "max"),
                                         leads=("target", "size"), closed=("target", "sum")).reset_index()
    weights, offset = [], 0
    for i, feat in enumerate(features):
        for j, value in enumerate(enc.categories_[i]):
            weights.append((feat, str(value), float(clf.coef_[0][offset + j])))
        offset += len(enc.categories_[i])
    con.execute("create table lead_model_weights (feature varchar, value varchar, weight double)")
    con.executemany("insert into lead_model_weights values (?, ?, ?)", weights)
    con.execute("create table lead_model_deciles (decile integer, min_score double, max_score double, leads integer,"
                " closed integer)")
    con.executemany("insert into lead_model_deciles values (?, ?, ?, ?, ?)",
                    [tuple(r) for r in deciles[["decile", "min_score", "max_score", "leads", "closed"]]
                     .itertuples(index=False)])
    info = {"intercept": float(clf.intercept_[0]), "auc": round(float(auc), 3), "train_leads": len(train),
            "test_leads": len(test), "test_close_rate": float(test["target"].mean()),
            "top_landing_pages": [str(p) for p in top_pages],
            "trained_until": str(train["first_contact_date"].max().date()),
            "tested_from": str(test["first_contact_date"].min().date())}
    con.execute("create table lead_model_info as select ? as info", [json.dumps(info)])
    return {"lead_model_auc": info["auc"], "lead_model_weights": len(weights)}


def revenue_forecast(con: duckdb.DuckDBPyConnection, horizon: int = 6) -> dict:
    """A damped-trend (Holt) forecast of monthly revenue with a band from the one-step errors. Parameters are chosen
    on the history by the smallest one-step error, and the last 4 months are held out to report its accuracy."""
    rows = con.execute(f"""
        select cast(date_trunc('month', purchase_date) as date) m,
               sum(case when not is_cancelled then order_value else 0 end) revenue
        from orders where purchase_date between '{FIRST}' and '{LAST}' group by 1 order by 1""").fetchall()
    months, y = [r[0] for r in rows], np.array([float(r[1]) for r in rows])

    def holt(series, a, b, phi):
        level, trend, fitted = series[0], series[1] - series[0], []
        for v in series:
            fitted.append(level + phi * trend)
            new_level = a * v + (1 - a) * (level + phi * trend)
            trend = b * (new_level - level) + (1 - b) * phi * trend
            level = new_level
        return np.array(fitted), level, trend

    def fit(series):
        best = None
        for a in np.linspace(0.1, 0.9, 9):
            for b in np.linspace(0.05, 0.5, 10):
                for phi in (0.8, 0.85, 0.9, 0.95):
                    f, lv, tr = holt(series, a, b, phi)
                    err = float(np.mean((series[2:] - f[2:]) ** 2))
                    if best is None or err < best[0]:
                        best = (err, a, b, phi, lv, tr)
        return best

    def ahead(level, trend, phi, h):
        return np.array([level + sum(phi ** k for k in range(1, i + 1)) * trend for i in range(1, h + 1)])

    holdout = 4
    _, a, b, phi, lv, tr = fit(y[:-holdout])
    test_pred = ahead(lv, tr, phi, holdout)
    mape = float(np.mean(np.abs((y[-holdout:] - test_pred) / y[-holdout:])))
    err, a, b, phi, lv, tr = fit(y)
    sigma = math.sqrt(err)
    pred = ahead(lv, tr, phi, horizon)
    con.execute("create table revenue_forecast (period date, actual double, forecast double, low double, high double)")
    out = [(m, float(v), None, None, None) for m, v in zip(months, y, strict=True)]
    last = months[-1]
    for i, p in enumerate(pred, start=1):
        yy, mm = last.year + (last.month - 1 + i) // 12, (last.month - 1 + i) % 12 + 1
        band = 1.96 * sigma * math.sqrt(i)
        out.append((f"{yy}-{mm:02d}-01", None, float(p), float(max(0, p - band)), float(p + band)))
    con.executemany("insert into revenue_forecast values (?, ?, ?, ?, ?)", out)
    info = {"method": "damped Holt (additive trend)", "alpha": round(float(a), 2), "beta": round(float(b), 2),
            "phi": phi, "holdout_months": holdout, "holdout_mape": round(mape, 3), "horizon": horizon}
    con.execute("create table forecast_info as select ? as info", [json.dumps(info)])
    return {"forecast_holdout_mape": info["holdout_mape"]}


def data_quality(con: duckdb.DuckDBPyConnection) -> dict:
    """dbt's own results (data and unit tests) and the model lineage, from the last build's artifacts."""
    target = ROOT / "target"
    manifest = json.loads((target / "manifest.json").read_text(encoding="utf-8"))
    nodes = manifest["nodes"]
    results = []
    for name in ("run_results_build.json", "run_results_unit.json"):
        f = target / name
        if not f.exists():
            continue
        for r in json.loads(f.read_text(encoding="utf-8"))["results"]:
            uid = r["unique_id"]
            if not uid.startswith(("test.", "unit_test.")):
                continue
            node = nodes.get(uid) or manifest.get("unit_tests", {}).get(uid, {})
            attached = node.get("attached_node") or node.get("model") or ""
            kind = "unit" if uid.startswith("unit_test.") else (
                "generic" if node.get("test_metadata") else "singular")
            results.append((uid.split(".")[-1] if kind != "generic" else node.get("name", uid), kind,
                            (node.get("test_metadata") or {}).get("name", "unit" if kind == "unit" else "custom"),
                            str(attached).split(".")[-1], node.get("column_name"), r["status"],
                            r.get("failures"), float(r.get("execution_time") or 0)))
    con.execute("create table test_results (name varchar, kind varchar, test_type varchar, model varchar, "
                "column_name varchar, status varchar, failures integer, seconds double)")
    con.executemany("insert into test_results values (?, ?, ?, ?, ?, ?, ?, ?)", results)
    models, edges = [], []
    for n in nodes.values():
        if n["resource_type"] not in ("model", "snapshot", "seed"):
            continue
        layer = n["resource_type"] if n["resource_type"] != "model" else (n["fqn"][1] if len(n["fqn"]) > 2 else "model")
        models.append((n["name"], n["resource_type"], layer, (n.get("description") or "").strip(),
                       n.get("config", {}).get("materialized"), len(n.get("columns", {})),
                       bool(n.get("config", {}).get("contract", {}).get("enforced"))))
        for parent in n.get("depends_on", {}).get("nodes", []):
            if parent.split(".")[0] in ("model", "snapshot", "seed", "source"):
                edges.append((parent.split(".")[-1], n["name"]))
    con.execute("create table catalog_models (name varchar, resource_type varchar, layer varchar, description varchar,"
                " materialized varchar, columns integer, contract boolean)")
    con.executemany("insert into catalog_models values (?, ?, ?, ?, ?, ?, ?)", models)
    con.execute("create table lineage_edges (parent varchar, child varchar)")
    con.executemany("insert into lineage_edges values (?, ?)", sorted(set(edges)))
    return {"test_results": len(results), "catalog_models": len(models), "lineage_edges": len(set(edges))}


def build_all(con: duckdb.DuckDBPyConnection) -> dict:
    import review_index
    summary = {}
    for step in (copy_facts, delivery_review_curve, lead_model, revenue_forecast, data_quality, review_index.build):
        summary.update(step(con))
    return summary
