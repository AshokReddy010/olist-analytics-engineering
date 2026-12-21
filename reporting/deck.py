"""The PowerPoint half of the monthly business review: eight slides, native charts, every headline computed.

No sentence on a slide is typed in by hand. Each title states what the data shows for the chosen month, so the
deck stays true when the month changes.
"""

from __future__ import annotations

from datetime import datetime, timezone

import numpy as np
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LABEL_POSITION, XL_LEGEND_POSITION
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Emu, Inches, Pt

from .data import ReviewData, kpis, month_label, shift_month

INK = RGBColor(0x1F, 0x2A, 0x44)
TEAL = RGBColor(0x0F, 0x8B, 0x8D)
CORAL = RGBColor(0xD1, 0x49, 0x5B)
MUTED = RGBColor(0x5A, 0x64, 0x78)
LIGHT = RGBColor(0xF3, 0xF5, 0xF9)
GRID = RGBColor(0xD9, 0xDE, 0xE7)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
GOOD = RGBColor(0x1A, 0x7F, 0x37)
HEAD_FONT = "Cambria"
BODY_FONT = "Calibri"
AUTHOR = "Ashok Reddy Bhimavarapu"

W, H = Inches(13.333), Inches(7.5)
MARGIN = Inches(0.6)


def _brl(value: float) -> str:
    if abs(value) >= 1_000_000:
        return f"R${value / 1_000_000:.2f}m"
    if abs(value) >= 1_000:
        return f"R${value / 1_000:.0f}k"
    return f"R${value:,.0f}"


def _pct(value: float | None, signed: bool = False, digits: int = 1) -> str:
    if value is None:
        return "n/a"
    return f"{value:+.{digits}%}" if signed else f"{value:.{digits}%}"


def _change(now: float, before: float | None) -> float | None:
    return None if not before else now / before - 1


def _text(
    slide,
    x,
    y,
    w,
    h,
    text,
    size=14,
    bold=False,
    color=INK,
    font=BODY_FONT,
    align=PP_ALIGN.LEFT,
    anchor=MSO_ANCHOR.TOP,
    italic=False,
    name=None,
):
    box = slide.shapes.add_textbox(x, y, w, h)
    if name:
        box.name = name
    tf = box.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    lines = text if isinstance(text, list) else [text]
    for i, line in enumerate(lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        run = p.add_run()
        run.text = line
        run.font.size = Pt(size)
        run.font.bold = bold
        run.font.italic = italic
        run.font.name = font
        run.font.color.rgb = color
        if i:
            p.space_before = Pt(6)
    return box


def _title(slide, text: str, kicker: str | None = None) -> None:
    if kicker:
        _text(
            slide,
            MARGIN,
            Inches(0.45),
            W - 2 * MARGIN,
            Inches(0.35),
            kicker,
            size=13,
            color=TEAL,
            bold=True,
            name="Kicker",
        )
    _text(
        slide, MARGIN, Inches(0.8), W - 2 * MARGIN, Inches(1.1), text, size=30, bold=True, font=HEAD_FONT, name="Title"
    )


def _footer(slide, data: ReviewData, page: int) -> None:
    _text(
        slide,
        MARGIN,
        H - Inches(0.45),
        Inches(9),
        Inches(0.3),
        f"Olist marketplace, monthly business review, {month_label(data.month)}. Source: dbt warehouse.",
        size=10,
        color=MUTED,
        name="Footer",
    )
    _text(
        slide,
        W - MARGIN - Inches(1),
        H - Inches(0.45),
        Inches(1),
        Inches(0.3),
        str(page),
        size=10,
        color=MUTED,
        align=PP_ALIGN.RIGHT,
        name="Page number",
    )


def _style_chart(chart, number_format: str, legend: bool = False) -> None:
    chart.font.name = BODY_FONT
    chart.font.size = Pt(12)
    chart.font.color.rgb = MUTED
    chart.has_legend = legend
    if legend:
        chart.legend.position = XL_LEGEND_POSITION.TOP
        chart.legend.include_in_layout = False
        chart.legend.font.size = Pt(12)
    value_axis = chart.value_axis
    value_axis.has_major_gridlines = True
    value_axis.major_gridlines.format.line.color.rgb = GRID
    value_axis.format.line.fill.background()
    value_axis.tick_labels.number_format = number_format
    value_axis.tick_labels.number_format_is_linked = False
    chart.category_axis.format.line.color.rgb = GRID
    chart.category_axis.has_major_gridlines = False


def _short_month(month: str) -> str:
    return datetime.strptime(month, "%Y-%m").strftime("%b %y")


def _slide(prs):
    return prs.slides.add_slide(prs.slide_layouts[6])


def _cover(prs, data: ReviewData) -> None:
    s = _slide(prs)
    bg = s.background.fill
    bg.solid()
    bg.fore_color.rgb = INK
    _text(s, MARGIN, Inches(2.2), Inches(11), Inches(0.5), "Olist marketplace", size=20, color=TEAL, bold=True)
    _text(
        s,
        MARGIN,
        Inches(2.8),
        Inches(11.5),
        Inches(1.4),
        "Monthly business review",
        size=54,
        bold=True,
        color=WHITE,
        font=HEAD_FONT,
    )
    _text(s, MARGIN, Inches(4.15), Inches(11), Inches(0.6), month_label(data.month), size=28, color=WHITE)
    _text(
        s,
        MARGIN,
        Inches(6.4),
        Inches(12),
        Inches(0.4),
        f"Built from the dbt warehouse on {datetime.now(timezone.utc):%d %B %Y}. The workbook with the same "
        "figures, by month, state, category and seller, is published alongside this deck.",
        size=12,
        color=RGBColor(0xB8, 0xC1, 0xD1),
    )


def _stat_card(slide, x, y, w, h, label, value, lines):
    card = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, x, y, w, h)
    card.adjustments[0] = 0.06
    card.fill.solid()
    card.fill.fore_color.rgb = LIGHT
    card.line.fill.background()
    card.shadow.inherit = False
    card.name = f"Card {label}"
    pad = Inches(0.3)
    _text(slide, x + pad, y + Inches(0.25), w - 2 * pad, Inches(0.4), label, size=14, color=MUTED, bold=True)
    _text(slide, x + pad, y + Inches(0.7), w - 2 * pad, Inches(1.0), value, size=40, bold=True, font=HEAD_FONT)
    for i, (text, color) in enumerate(lines):
        _text(
            slide, x + pad, y + Inches(1.75) + Inches(0.38) * i, w - 2 * pad, Inches(0.35), text, size=13, color=color
        )


def _direction_color(change: float | None, up_is_good: bool = True) -> RGBColor:
    if change is None or change == 0:
        return MUTED
    return GOOD if (change > 0) == up_is_good else CORAL


def _headline(prs, data: ReviewData) -> None:
    now = kpis(data, data.month)
    prior = kpis(data, shift_month(data.month, -1))
    last_year = kpis(data, shift_month(data.month, -12))
    s = _slide(prs)
    rev_mom = _change(now["revenue"], prior and prior["revenue"])
    rev_yoy = _change(now["revenue"], last_year and last_year["revenue"])
    direction = "up" if (rev_yoy or 0) >= 0 else "down"
    title = f"Revenue of {_brl(now['revenue'])}, {direction} {abs(rev_yoy or 0):.0%} on a year ago"
    if rev_mom is not None:
        prior_name = month_label(shift_month(data.month, -1)).split()[0]
        title += f" and {'up' if rev_mom >= 0 else 'down'} {abs(rev_mom):.1%} on {prior_name}"
    _title(s, title, kicker=f"{month_label(data.month)} at a glance")

    def vs(metric, before, fmt="ratio", up_is_good=True):
        if before is None or now[metric] is None or before[metric] is None:
            return ("no comparison", MUTED)
        if fmt == "ratio":
            change = _change(now[metric], before[metric])
            return (f"{_pct(change, signed=True)}", _direction_color(change, up_is_good))
        if fmt == "points":
            diff = (now[metric] - before[metric]) * 100
            return (f"{diff:+.1f} pts", _direction_color(diff, up_is_good))
        diff = now[metric] - before[metric]
        return (f"{diff:+.2f}", _direction_color(diff, up_is_good))

    cards = [
        ("Revenue", _brl(now["revenue"]), "revenue", "ratio", True),
        ("Orders", f"{now['orders']:,}", "orders", "ratio", True),
        ("Late delivery rate", _pct(now["late_rate"]), "late_rate", "points", False),
        ("Average review score", f"{now['review']:.2f}", "review", "diff", True),
    ]
    gap = Inches(0.3)
    cw = (W - 2 * MARGIN - 3 * gap) / 4
    for i, (label, value, metric, fmt, good) in enumerate(cards):
        m_text, m_col = vs(metric, prior, fmt, good)
        y_text, y_col = vs(metric, last_year, fmt, good)
        _stat_card(
            s,
            MARGIN + i * (cw + gap),
            Inches(2.3),
            cw,
            Inches(2.75),
            label,
            value,
            [(f"{m_text} on prior month", m_col), (f"{y_text} on a year ago", y_col)],
        )
    aov = now["aov"]
    _text(
        s,
        MARGIN,
        Inches(5.45),
        W - 2 * MARGIN,
        Inches(1.0),
        [
            f"{now['customers']:,} customers placed orders worth {_brl(aov).replace('R$', 'R$ ')} on average. "
            "Green is good news and red bad: for the late delivery rate a rise is bad.",
            "Changes in the late delivery rate are in percentage points.",
        ],
        size=14,
        color=MUTED,
    )
    _footer(s, data, 2)


def _revenue_trend(prs, data: ReviewData) -> None:
    s = _slide(prs)
    window = data.monthly[data.monthly["month"] <= data.month].tail(20)
    peak = window.loc[window["revenue"].idxmax()]
    now = window.iloc[-1]
    if peak["month"] == now["month"]:
        title = f"{month_label(data.month)} is the highest month for revenue in the last {len(window)}"
    else:
        below = 1 - now["revenue"] / peak["revenue"]
        title = f"Revenue is {below:.0%} below its peak of {_brl(peak['revenue'])} in {month_label(peak['month'])}"
    _title(s, title, kicker="Revenue by month")
    cd = CategoryChartData()
    cd.categories = [_short_month(m) for m in window["month"]]
    cd.add_series("Revenue (BRL)", [round(v, 0) for v in window["revenue"]])
    frame = s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, MARGIN, Inches(2.0), W - 2 * MARGIN, Inches(4.6), cd)
    frame.name = "Revenue chart"
    chart = frame.chart
    _style_chart(chart, '"R$"#,##0,"k"')
    chart.has_title = False
    plot = chart.plots[0]
    plot.gap_width = 40
    series = plot.series[0]
    series.format.fill.solid()
    series.format.fill.fore_color.rgb = GRID
    point = series.points[len(window) - 1]
    point.format.fill.solid()
    point.format.fill.fore_color.rgb = TEAL
    point.data_label.has_text_frame = True
    point.data_label.text_frame.text = _brl(now["revenue"])
    point.data_label.position = XL_LABEL_POSITION.OUTSIDE_END
    point.data_label.font.bold = True
    point.data_label.font.color.rgb = INK
    _footer(s, data, 3)


def _delivery(prs, data: ReviewData) -> None:
    s = _slide(prs)
    window = data.monthly[data.monthly["month"] <= data.month].tail(20).copy()
    window["late_rate"] = window["late"] / window["delivered"]
    window["review"] = window["review_points"] / window["reviewed"]
    r = float(np.corrcoef(window["late_rate"], window["review"])[0, 1])
    worst = window.loc[window["late_rate"].idxmax()]
    if r <= -0.5:
        title = "When more orders arrive late, review scores fall in the same month"
    else:
        title = "Late deliveries and review scores did not move together this period"
    _title(s, title, kicker="Delivery and customer satisfaction")
    cats = [_short_month(m) for m in window["month"]]
    half = (W - 2 * MARGIN - Inches(0.4)) / 2
    for i, (name, values, fmt, color) in enumerate(
        [
            ("Late delivery rate", [round(v, 4) for v in window["late_rate"]], "0%", CORAL),
            ("Average review score", [round(v, 3) for v in window["review"]], "0.0", TEAL),
        ]
    ):
        cd = CategoryChartData()
        cd.categories = cats
        cd.add_series(name, values)
        frame = s.shapes.add_chart(
            XL_CHART_TYPE.LINE_MARKERS, MARGIN + i * (half + Inches(0.4)), Inches(2.0), half, Inches(3.6), cd
        )
        frame.name = f"{name} chart"
        chart = frame.chart
        _style_chart(chart, fmt)
        chart.has_title = True
        chart.chart_title.text_frame.text = name
        chart.chart_title.text_frame.paragraphs[0].runs[0].font.size = Pt(14)
        chart.chart_title.text_frame.paragraphs[0].runs[0].font.bold = True
        chart.chart_title.text_frame.paragraphs[0].runs[0].font.color.rgb = INK
        series = chart.plots[0].series[0]
        series.format.line.color.rgb = color
        series.format.line.width = Pt(2.5)
        series.smooth = False
        series.marker.format.fill.solid()
        series.marker.format.fill.fore_color.rgb = color
        series.marker.format.line.color.rgb = color
        if i == 1:
            chart.value_axis.minimum_scale = 3.5
            chart.value_axis.maximum_scale = 4.5
    _text(
        s,
        MARGIN,
        Inches(5.85),
        W - 2 * MARGIN,
        Inches(1.0),
        [
            f"Across these {len(window)} months the two series have a correlation of {r:.2f}. The worst month was "
            f"{month_label(worst['month'])}, when {worst['late_rate']:.1%} of delivered orders were late.",
            "A correlation between monthly averages does not show the size of the effect on a single order; the "
            "R study in analysis/ measures that order by order.",
        ],
        size=14,
        color=MUTED,
    )
    _footer(s, data, 4)


def _states(prs, data: ReviewData) -> None:
    s = _slide(prs)
    month = data.states[data.states["month"] == data.month].copy()
    month["late_rate"] = month["late"] / month["delivered"].where(month["delivered"] > 0)
    month = month.sort_values("revenue", ascending=False)
    total = month["revenue"].sum()
    top = month.iloc[0]
    eligible = month[month["delivered"] >= 100]
    marketplace_late = month["late"].sum() / month["delivered"].sum()
    worst = eligible.loc[eligible["late_rate"].idxmax()] if not eligible.empty else None
    title = f"{top['state']} brings {top['revenue'] / total:.0%} of revenue"
    if worst is not None:
        title += f"; deliveries to {worst['state']} run late most often"
    _title(s, title, kicker="Customer states")
    ten = month.head(10).iloc[::-1]
    cd = CategoryChartData()
    cd.categories = list(ten["state"])
    cd.add_series("Revenue (BRL)", [round(v, 0) for v in ten["revenue"]])
    frame = s.shapes.add_chart(XL_CHART_TYPE.BAR_CLUSTERED, MARGIN, Inches(2.0), Inches(7.2), Inches(4.6), cd)
    frame.name = "States chart"
    chart = frame.chart
    _style_chart(chart, '"R$"#,##0,"k"')
    chart.has_title = False
    chart.plots[0].gap_width = 35
    series = chart.plots[0].series[0]
    series.format.fill.solid()
    series.format.fill.fore_color.rgb = TEAL
    chart.plots[0].has_data_labels = True
    labels = chart.plots[0].data_labels
    labels.number_format = '"R$"#,##0,"k"'
    labels.number_format_is_linked = False
    labels.position = XL_LABEL_POSITION.OUTSIDE_END
    labels.font.size = Pt(11)
    side = MARGIN + Inches(7.6)
    _text(s, side, Inches(2.1), Inches(4.5), Inches(0.4), "Late delivery rate, largest states", size=14, bold=True)
    rows = eligible.sort_values("late_rate", ascending=False).head(6)
    for i, st in enumerate(rows.itertuples(index=False)):
        y = Inches(2.65) + Inches(0.48) * i
        color = CORAL if st.late_rate >= marketplace_late * 1.5 else INK
        _text(s, side, y, Inches(1.2), Inches(0.4), st.state, size=16, bold=True, color=color)
        _text(s, side + Inches(1.2), y, Inches(1.6), Inches(0.4), _pct(st.late_rate), size=16, color=color)
        _text(s, side + Inches(2.6), y, Inches(2.0), Inches(0.4), f"{st.delivered:,} delivered", size=12, color=MUTED)
    _text(
        s,
        side,
        Inches(5.65),
        Inches(4.6),
        Inches(0.9),
        f"Marketplace: {_pct(marketplace_late)}. Red is 1.5 times that or more. Only states with 100 or more "
        "delivered orders this month are compared.",
        size=12,
        color=MUTED,
    )
    _footer(s, data, 5)


def _categories(prs, data: ReviewData) -> None:
    s = _slide(prs)
    prior_month = shift_month(data.month, -1)
    cat = data.categories
    now = cat[cat["month"] == data.month].set_index("category")["revenue"]
    before = cat[cat["month"] == prior_month].set_index("category")["revenue"]
    top = now.sort_values(ascending=False).head(8)
    both = top.to_frame("now").join(before.rename("before"), how="left").fillna(0)
    both["change"] = np.where(both["before"] > 0, both["now"] / both["before"] - 1, np.nan)
    movers = both.dropna(subset=["change"])
    up = movers["change"].idxmax() if not movers.empty else None
    down = movers["change"].idxmin() if not movers.empty else None
    pretty = lambda c: c.replace("_", " ").capitalize()  # noqa: E731
    if up is not None and down is not None and up != down:
        title = (
            f"Among the largest categories, {pretty(up).lower()} grew most ({movers.loc[up, 'change']:+.0%}) and "
            f"{pretty(down).lower()} fell most ({movers.loc[down, 'change']:+.0%})"
        )
    else:
        title = "Revenue by category against the month before"
    _title(s, title, kicker="Product categories")
    order = both.iloc[::-1]
    cd = CategoryChartData()
    cd.categories = [pretty(c) for c in order.index]
    cd.add_series(month_label(prior_month), [round(v, 0) for v in order["before"]])
    cd.add_series(month_label(data.month), [round(v, 0) for v in order["now"]])
    frame = s.shapes.add_chart(XL_CHART_TYPE.BAR_CLUSTERED, MARGIN, Inches(2.0), W - 2 * MARGIN, Inches(4.7), cd)
    frame.name = "Categories chart"
    chart = frame.chart
    _style_chart(chart, '"R$"#,##0,"k"', legend=True)
    chart.plots[0].gap_width = 45
    chart.plots[0].overlap = -10
    for series, color in zip(chart.plots[0].series, [GRID, TEAL], strict=True):
        series.format.fill.solid()
        series.format.fill.fore_color.rgb = color
    _footer(s, data, 6)


def _sellers(prs, data: ReviewData) -> None:
    s = _slide(prs)
    counts = data.seller_counts.set_index("standing")
    at_risk = int(counts.loc["at risk", "sellers"]) if "at risk" in counts.index else 0
    rated = int(counts.drop(index="not rated", errors="ignore")["sellers"].sum())
    share = float(counts.loc["at risk", "revenue"] / counts["revenue"].sum()) if at_risk else 0.0
    _title(
        s,
        f"{at_risk} sellers fail two or more standards; they made {share:.0%} of all revenue",
        kicker="Sellers at risk",
    )
    std = data.standards
    _text(
        s,
        MARGIN,
        Inches(2.2),
        W - 2 * MARGIN,
        Inches(0.5),
        f"Standards: late shipment under {std['max_late_shipment_rate']:.0%}, late delivery under "
        f"{std['max_late_delivery_rate']:.0%}, negative reviews under {std['max_negative_review_rate']:.0%}, "
        f"cancellations under {std['max_cancellation_rate']:.0%}. {rated:,} sellers have enough orders to be "
        "rated.",
        size=13,
        color=MUTED,
    )
    top = data.sellers_at_risk.head(8)
    rows, cols = len(top) + 1, 6
    table = s.shapes.add_table(rows, cols, MARGIN, Inches(2.75), W - 2 * MARGIN, Inches(0.38) * rows).table
    headers = ["Seller", "State", "Revenue", "Late shipment", "Late delivery", "Negative reviews"]
    widths = [3.6, 1.2, 1.9, 1.7, 1.7, 2.0]
    for row in table.rows:
        row.height = Inches(0.38)
    for c, (head, width) in enumerate(zip(headers, widths, strict=True)):
        table.columns[c].width = Inches(width)
        cell = table.cell(0, c)
        cell.text = head
        cell.fill.solid()
        cell.fill.fore_color.rgb = INK
        para = cell.text_frame.paragraphs[0]
        para.runs[0].font.size = Pt(13)
        para.runs[0].font.bold = True
        para.runs[0].font.color.rgb = WHITE
        para.runs[0].font.name = BODY_FONT

    def rate(num, den):
        return num / den if den else None

    for r, sel in enumerate(top.itertuples(index=False), start=1):
        values = [
            (f"{sel.seller_id[:10]}…, {sel.seller_city.title()}", None),
            (sel.seller_state, None),
            (_brl(sel.revenue), None),
            (rate(sel.late_shipped_orders, sel.shipped_orders), std["max_late_shipment_rate"]),
            (rate(sel.late_delivered_orders, sel.delivered_orders), std["max_late_delivery_rate"]),
            (rate(sel.negative_reviews, sel.reviewed_orders), std["max_negative_review_rate"]),
        ]
        for c, (value, limit) in enumerate(values):
            cell = table.cell(r, c)
            cell.text = value if isinstance(value, str) else _pct(value)
            cell.fill.solid()
            cell.fill.fore_color.rgb = WHITE if r % 2 else LIGHT
            run = cell.text_frame.paragraphs[0].runs[0]
            run.font.size = Pt(12)
            run.font.name = BODY_FONT
            fails = limit is not None and value is not None and value > limit
            run.font.color.rgb = CORAL if fails else INK
            run.font.bold = bool(fails)
    _text(
        s,
        MARGIN,
        H - Inches(0.9),
        W - 2 * MARGIN,
        Inches(0.35),
        "Rates over each seller's whole history; red rates break a standard. The workbook lists the 30 largest "
        "and lets you change the thresholds.",
        size=12,
        color=MUTED,
    )
    _footer(s, data, 7)


def _definitions(prs, data: ReviewData) -> None:
    s = _slide(prs)
    _title(s, "How the figures are defined", kicker="Notes")
    items = [
        (
            "Revenue",
            "Items plus freight on orders that were not cancelled, in Brazilian reais. The dbt semantic "
            "layer metric of the same name.",
        ),
        (
            "Orders",
            "Orders that were not cancelled or unavailable. Customers count everyone who placed an order in "
            "the month, including orders later cancelled, as the semantic layer does.",
        ),
        (
            "Late delivery rate",
            "Delivered orders that arrived after the date promised at purchase, over delivered "
            "orders. Months are the month the order was placed.",
        ),
        ("Review score", "Mean of the 1 to 5 score over orders with a review."),
        (
            "Months shown",
            "Months with at least 500 orders: January 2017 to August 2018. The public data has a gap in "
            "late 2016 and ends part-way through September 2018.",
        ),
        (
            "Reproduce it",
            "python -m reporting.business_review --month " + data.month + " after building the "
            "warehouse. CI rebuilds both files on every change to the models.",
        ),
    ]
    for i, (k, v) in enumerate(items):
        y = Inches(2.05) + Inches(0.78) * i
        _text(s, MARGIN, y, Inches(2.8), Inches(0.7), k, size=15, bold=True, color=TEAL)
        _text(s, MARGIN + Inches(3.0), y, Inches(9.0), Inches(0.75), v, size=14, color=INK)
    _footer(s, data, 8)


def build_deck(data: ReviewData, path) -> None:
    prs = Presentation()
    prs.slide_width, prs.slide_height = Emu(W), Emu(H)
    prs.core_properties.author = AUTHOR
    prs.core_properties.last_modified_by = AUTHOR
    prs.core_properties.title = f"Olist monthly business review, {month_label(data.month)}"
    _cover(prs, data)
    _headline(prs, data)
    _revenue_trend(prs, data)
    _delivery(prs, data)
    _states(prs, data)
    _categories(prs, data)
    _sellers(prs, data)
    _definitions(prs, data)
    prs.save(path)
