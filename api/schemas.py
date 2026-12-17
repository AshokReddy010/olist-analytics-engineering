"""Response models: the API's public contract, also published as OpenAPI at /docs."""
from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

Grain = Literal["month", "quarter", "year"]


class Health(BaseModel):
    status: Literal["ok"]
    version: str
    built_at: str = Field(description="When the serving database was built (UTC).")
    metrics: int
    metric_values: int


class MetricSummary(BaseModel):
    name: str
    label: str
    description: str
    type: Literal["simple", "ratio", "cumulative", "derived", "conversion"]
    semantic_model: str


class MetricDetail(MetricSummary):
    sql: str = Field(description="The SQL the semantic layer generates for this metric by month.")
    grains: list[Grain]
    dimensions: dict[str, list[str]] = Field(description="Each allowed breakdown and its values.")


class Point(BaseModel):
    period: date
    value: float | None


class Series(BaseModel):
    dimension_value: str = Field(description="Empty when the metric is not broken down.")
    points: list[Point]


class MetricValues(BaseModel):
    metric: str
    label: str
    grain: Grain
    dimension: str
    series: list[Series]


class SellerVersion(BaseModel):
    seller_sk: str
    version: int
    seller_city: str
    seller_state: str
    valid_from: datetime
    valid_to: datetime
    is_current: bool


class SellerHistory(BaseModel):
    seller_id: str
    order_count: int
    revenue: float
    versions: list[SellerVersion]


class ChangedSeller(BaseModel):
    seller_id: str
    versions: int
    current_state: str
    first_state: str


class Page(BaseModel):
    total: int
    limit: int
    offset: int
    items: list[ChangedSeller]


class FunnelRow(BaseModel):
    origin: str
    leads: int
    closed_deals: int
    activated_sellers: int
    lead_to_close_rate: float
    close_to_activation_rate: float | None
    median_days_to_close: float | None
    revenue_from_channel: float


class Problem(BaseModel):
    detail: str
