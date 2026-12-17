"""The global filters every operational page shares: date range, customer state, product category, payment type.

`Filters` is a FastAPI dependency; `order_where` turns it into a parameterised WHERE clause over the orders table, so
user input never becomes SQL text.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from fastapi import HTTPException, Query

DATA_START, DATA_END = date(2017, 1, 1), date(2018, 8, 31)   # complete months; the extract thins out outside them


@dataclass(frozen=True)
class Filters:
    start: date
    end: date
    state: str | None
    category: str | None
    payment_type: str | None

    def days(self) -> int:
        return (self.end - self.start).days + 1


def filters(
    start: date = Query(DATA_START, description="First purchase date (inclusive)."),
    end: date = Query(DATA_END, description="Last purchase date (inclusive)."),
    state: str | None = Query(None, pattern=r"^[A-Z]{2}$", description="Customer state, e.g. SP."),
    category: str | None = Query(None, max_length=80, description="Product category (English name)."),
    payment_type: str | None = Query(None, max_length=30, description="Main payment type, e.g. credit_card."),
) -> Filters:
    if start > end:
        raise HTTPException(422, "start must be on or before end")
    return Filters(start=start, end=end, state=state, category=category, payment_type=payment_type)


def order_where(f: Filters, alias: str = "o") -> tuple[str, list]:
    """WHERE clause and parameters selecting the orders that match the filters."""
    where = [f"{alias}.purchase_date between ? and ?"]
    params: list = [f.start, f.end]
    if f.state:
        where.append(f"{alias}.customer_state = ?")
        params.append(f.state)
    if f.payment_type:
        where.append(f"{alias}.main_payment_type = ?")
        params.append(f.payment_type)
    if f.category:
        where.append(f"exists (select 1 from order_items ci where ci.order_id = {alias}.order_id "
                     "and ci.category_name = ?)")
        params.append(f.category)
    return " and ".join(where), params


def shifted(f: Filters) -> Filters:
    """The same filters over the period of equal length just before, for period-over-period changes."""
    from datetime import timedelta
    length = f.end - f.start
    end = f.start - timedelta(days=1)
    return Filters(start=end - length, end=end, state=f.state, category=f.category, payment_type=f.payment_type)


# the one definition of revenue every operational query uses (the same as the semantic layer's revenue metric)
REVENUE = "case when not o.is_cancelled then o.order_value else 0 end"
VALID_ORDER = "case when not o.is_cancelled then 1 else 0 end"
