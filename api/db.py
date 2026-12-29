"""Read-only access to the serving database.

One DuckDB connection is opened at start-up in read-only mode and shared; each request gets its own cursor, which is
DuckDB's supported way to use one database from several threads. Read-only means the API can never change the data,
and several API processes can open the same file.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, ClassVar

import duckdb


class ServingDB:
    REQUIRED: ClassVar[frozenset[str]] = frozenset(
        {"metric_values", "metric_definitions", "seller_history", "sellers", "funnel_by_origin", "build_info",
         "orders", "order_items", "customers", "seller_scorecard", "products", "reviews", "cohort_retention",
         "lead_funnel", "delivery_review_curve", "lead_model_weights", "lead_model_deciles", "lead_model_info",
         "revenue_forecast", "forecast_info", "test_results", "catalog_models", "lineage_edges", "review_passages",
         "review_postings", "review_terms", "review_doc_len", "review_vectors", "review_term_vectors",
         "review_index_info"})

    def __init__(self, path: Path):
        if not Path(path).exists():
            raise FileNotFoundError(f"serving database not found: {path} (run scripts/build_metric_store.py)")
        self.path = Path(path)
        self._con = duckdb.connect(str(path), read_only=True)
        tables = {r[0] for r in self._con.execute("select table_name from information_schema.tables").fetchall()}
        missing = self.REQUIRED - tables
        if missing:
            raise RuntimeError(f"serving database {path} is missing tables: {sorted(missing)}")

    def rows(self, sql: str, params: list[Any] | None = None) -> list[dict[str, Any]]:
        cur = self._con.cursor()
        try:
            res = cur.execute(sql, params or [])
            cols = [d[0] for d in res.description]
            return [dict(zip(cols, r, strict=True)) for r in res.fetchall()]
        finally:
            cur.close()

    def one(self, sql: str, params: list[Any] | None = None) -> dict[str, Any]:
        found = self.rows(sql, params)
        return found[0] if found else {}

    def close(self) -> None:
        self._con.close()
