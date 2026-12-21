"""Pull everything the monthly business review needs from the warehouse, once.

Definitions follow the semantic layer (models/semantic/sem_orders.yml) so the review agrees with the app:
revenue is items plus freight on orders that were not cancelled, orders exclude cancelled and unavailable ones,
the late delivery rate is late orders over delivered orders, and the review score is averaged over reviewed orders.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from pathlib import Path

import duckdb
import pandas as pd
import yaml

# A month is reported only when it holds at least this many orders. The public extract has a three-month gap in
# late 2016 and stops part-way through September 2018 (16 orders), so this keeps January 2017 to August 2018.
MIN_ORDERS_FOR_A_MONTH = 500

ORDER_MEASURES = """
    sum(case when not is_cancelled then order_value else 0 end) as revenue,
    sum(case when not is_cancelled then 1 else 0 end) as orders,
    count(distinct customer_unique_id) as customers,
    sum(case when is_delivered and delivered_at is not null then 1 else 0 end) as delivered,
    sum(case when is_late then 1 else 0 end) as late,
    sum(case when review_score is not null then 1 else 0 end) as reviewed,
    coalesce(sum(review_score), 0) as review_points
"""


@dataclass
class ReviewData:
    month: str  # the reported month, "YYYY-MM"
    monthly: pd.DataFrame  # one row per reported month
    states: pd.DataFrame  # month x customer state
    categories: pd.DataFrame  # month x product category
    sellers_at_risk: pd.DataFrame  # sellers failing two or more standards, by revenue
    seller_counts: pd.DataFrame  # sellers by standing
    standards: dict  # the scorecard thresholds from dbt_project.yml
    built_from: str  # warehouse file name

    @property
    def months(self) -> list[str]:
        return list(self.monthly["month"])

    def row(self, month: str) -> pd.Series | None:
        hit = self.monthly[self.monthly["month"] == month]
        return None if hit.empty else hit.iloc[0]


def shift_month(month: str, by: int) -> str:
    year, mon = int(month[:4]), int(month[5:7])
    index = year * 12 + (mon - 1) + by
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def month_label(month: str) -> str:
    return date(int(month[:4]), int(month[5:7]), 1).strftime("%B %Y")


def load_standards(project_file: Path) -> dict:
    project = yaml.safe_load(project_file.read_text(encoding="utf-8"))
    return project["vars"]["seller_standards"]


def load(warehouse: Path, month: str | None, project_file: Path) -> ReviewData:
    con = duckdb.connect(str(warehouse), read_only=True)
    try:
        monthly = con.sql(
            f"""
            select strftime(purchase_month, '%Y-%m') as month, {ORDER_MEASURES}
            from fct_orders
            group by 1
            having sum(case when not is_cancelled then 1 else 0 end) >= {MIN_ORDERS_FOR_A_MONTH}
            order by 1
            """
        ).df()
        states = con.sql(
            f"""
            select strftime(purchase_month, '%Y-%m') as month, customer_state as state, {ORDER_MEASURES}
            from fct_orders
            group by 1, 2
            order by 1, 2
            """
        ).df()
        categories = con.sql(
            """
            select
                strftime(purchase_month, '%Y-%m') as month,
                coalesce(category_name, 'uncategorised') as category,
                sum(item_price + freight_value) as revenue,
                count(*) as items
            from fct_order_items
            where not is_cancelled
            group by 1, 2
            order by 1, 2
            """
        ).df()
        sellers_at_risk = con.sql(
            """
            select
                seller_id, seller_city, seller_state, revenue, orders, cancelled_orders,
                shipped_orders, late_shipped_orders, delivered_orders, late_delivered_orders,
                reviewed_orders, negative_reviews
            from mart_seller_scorecard
            where standing = 'at risk'
            order by revenue desc
            """
        ).df()
        seller_counts = con.sql(
            """
            select standing, count(*) as sellers, sum(revenue) as revenue
            from mart_seller_scorecard
            group by 1
            """
        ).df()
    finally:
        con.close()

    if monthly.empty:
        raise ValueError("The warehouse has no complete months: build it first (scripts/replay_history.sh).")
    month = month or monthly["month"].iloc[-1]
    if month not in set(monthly["month"]):
        raise ValueError(
            f"{month} is not a reported month; choose from {monthly['month'].iloc[0]} to {monthly['month'].iloc[-1]}."
        )
    reported = set(monthly["month"])
    states = states[states["month"].isin(reported)].reset_index(drop=True)
    categories = categories[categories["month"].isin(reported)].reset_index(drop=True)
    for frame in (monthly, states):
        for col in ("orders", "customers", "delivered", "late", "reviewed", "review_points"):
            frame[col] = frame[col].astype("int64")
        frame["revenue"] = frame["revenue"].astype(float).round(2)
    categories["revenue"] = categories["revenue"].astype(float).round(2)
    categories["items"] = categories["items"].astype("int64")
    sellers_at_risk["revenue"] = sellers_at_risk["revenue"].astype(float).round(2)
    return ReviewData(
        month=month,
        monthly=monthly,
        states=states,
        categories=categories,
        sellers_at_risk=sellers_at_risk,
        seller_counts=seller_counts,
        standards=load_standards(project_file),
        built_from=Path(warehouse).name,
    )


def kpis(data: ReviewData, month: str) -> dict | None:
    """The headline figures for one month, computed the same way as the workbook's formulas."""
    row = data.row(month)
    if row is None:
        return None
    return {
        "revenue": float(row["revenue"]),
        "orders": int(row["orders"]),
        "customers": int(row["customers"]),
        "aov": float(row["revenue"]) / row["orders"],
        "late_rate": row["late"] / row["delivered"] if row["delivered"] else None,
        "review": row["review_points"] / row["reviewed"] if row["reviewed"] else None,
    }
