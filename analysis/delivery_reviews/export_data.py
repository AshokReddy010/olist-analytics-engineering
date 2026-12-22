"""Export one row per delivered, reviewed order for the R study (analysis/delivery_reviews/study.Rmd).

    python analysis/delivery_reviews/export_data.py

Reads the dbt warehouse (olist.duckdb) and writes data/orders.csv next to this file; the CSV is not committed.
The main seller is the seller of the order's first item, used for the within-seller comparison.
"""

from __future__ import annotations

from pathlib import Path

import duckdb

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]

QUERY = """
with main_seller as (
    select order_id, seller_id
    from fct_order_items
    qualify row_number() over (partition by order_id order by order_item_number) = 1
)
select
    o.order_id,
    o.review_score,
    o.is_late,
    o.delivery_delta_days,
    o.days_to_deliver,
    o.order_value,
    o.freight_value,
    o.item_count,
    o.seller_count,
    o.customer_state,
    strftime(o.purchase_month, '%Y-%m') as purchase_month,
    s.seller_id
from fct_orders as o
inner join main_seller as s on o.order_id = s.order_id
where o.is_delivered
  and o.delivered_at is not null
  and o.review_score is not null
  and o.purchase_month between date '2017-01-01' and date '2018-08-01'
order by o.order_id
"""


def main() -> Path:
    out = HERE / "data" / "orders.csv"
    out.parent.mkdir(exist_ok=True)
    con = duckdb.connect(str(ROOT / "olist.duckdb"), read_only=True)
    try:
        con.sql(QUERY).write_csv(str(out))
        rows = con.sql(f"select count(*) from read_csv_auto('{out}')").fetchall()[0][0]
    finally:
        con.close()
    print(f"wrote {out.relative_to(ROOT)} ({rows:,} orders)")
    return out


if __name__ == "__main__":
    main()
