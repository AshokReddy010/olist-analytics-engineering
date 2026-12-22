"""The Excel half of the monthly business review.

The workbook is a small model, not a pasted report. The warehouse figures go in as raw counts and sums on the
Monthly and Data sheets; every rate, average, share and change is an Excel formula on top of them. The month on
the Summary sheet is a drop-down: change it and the Summary, States and Categories sheets recalculate for that
month without rerunning anything.
"""

from __future__ import annotations

from datetime import datetime, timezone

from openpyxl import Workbook
from openpyxl.chart import BarChart, LineChart, Reference
from openpyxl.comments import Comment
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

from .data import ReviewData, month_label

AUTHOR = "Ashok Reddy Bhimavarapu"
FONT = "Arial"
INK = "1F2A44"
TEAL = "0F8B8D"
CORAL = "D1495B"
GRID = "D9DEE7"
HEADER_FILL = PatternFill("solid", fgColor=INK)
INPUT_FILL = PatternFill("solid", fgColor="FFF2CC")
BAND_FILL = PatternFill("solid", fgColor="F3F5F9")
THIN = Side(style="thin", color=GRID)

BRL = '"R$"#,##0;("R$"#,##0);-'
BRL2 = '"R$"#,##0.00;("R$"#,##0.00);-'
COUNT = "#,##0;(#,##0);-"
PCT = "0.0%;(0.0%);-"
CHANGE = "+0.0%;-0.0%;0.0%"
POINTS = '+0.0" pts";-0.0" pts";0.0" pts"'
SCORE = "0.00"
SCORE_CHANGE = "+0.00;-0.00;0.00"


def _font(**kw) -> Font:
    return Font(name=FONT, **kw)


def _header(ws, row: int, labels: list[str], start_col: int = 1) -> None:
    for i, label in enumerate(labels):
        cell = ws.cell(row=row, column=start_col + i, value=label)
        cell.font = _font(bold=True, color="FFFFFF")
        cell.fill = HEADER_FILL
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[row].height = 42


def _title(ws, text: str, subtitle: str) -> None:
    ws["A1"] = text
    ws["A1"].font = _font(bold=True, size=16, color=INK)
    ws["A2"] = subtitle
    ws["A2"].font = _font(italic=True, size=9, color="5A6478")


def _widths(ws, widths: dict[str, float]) -> None:
    for col, width in widths.items():
        ws.column_dimensions[col].width = width


def _tidy_chart(chart) -> None:
    chart.roundedCorners = False
    if chart.legend is not None:
        chart.legend.overlay = False
    chart.x_axis.delete = False
    chart.y_axis.delete = False


def _monthly_sheet(wb: Workbook, data: ReviewData) -> int:
    ws = wb.create_sheet("Monthly")
    _title(ws, "Monthly figures", "Raw values from the warehouse in columns B to H; columns I to L are formulas.")
    headers = [
        "Month",
        "Revenue (BRL)",
        "Orders",
        "Customers",
        "Delivered orders",
        "Late orders",
        "Reviewed orders",
        "Review points",
        "Average order value (BRL)",
        "Late delivery rate",
        "Average review score",
        "Revenue vs prior month",
    ]
    _header(ws, 4, headers)
    first = 5
    for i, r in enumerate(data.monthly.itertuples(index=False)):
        row = first + i
        values = [r.month, r.revenue, r.orders, r.customers, r.delivered, r.late, r.reviewed, r.review_points]
        for col, value in enumerate(values, start=1):
            cell = ws.cell(row=row, column=col, value=value)
            cell.font = _font(color="0000FF" if col > 1 else "000000")
        ws.cell(row=row, column=9, value=f"=IFERROR(B{row}/C{row},0)")
        ws.cell(row=row, column=10, value=f"=IFERROR(F{row}/E{row},0)")
        ws.cell(row=row, column=11, value=f"=IFERROR(H{row}/G{row},0)")
        ws.cell(row=row, column=12, value="" if i == 0 else f"=IFERROR(B{row}/B{row - 1}-1,0)")
        for col in range(9, 13):
            ws.cell(row=row, column=col).font = _font()
        if i % 2:
            for col in range(1, 13):
                ws.cell(row=row, column=col).fill = BAND_FILL
    last = first + len(data.monthly) - 1
    formats = {
        2: BRL,
        3: COUNT,
        4: COUNT,
        5: COUNT,
        6: COUNT,
        7: COUNT,
        8: COUNT,
        9: BRL2,
        10: PCT,
        11: SCORE,
        12: CHANGE,
    }
    for col, fmt in formats.items():
        for row in range(first, last + 1):
            ws.cell(row=row, column=col).number_format = fmt
    ws.cell(row=4, column=2).comment = Comment(
        "Items plus freight on orders that were not cancelled (dbt metric: revenue).", AUTHOR
    )
    ws.cell(row=4, column=10).comment = Comment(
        "Late orders divided by delivered orders (dbt metric: late_delivery_rate).", AUTHOR
    )
    ws.freeze_panes = "B5"
    _widths(
        ws, {"A": 10, "B": 16, "C": 10, "D": 11, "E": 12, "F": 10, "G": 12, "H": 12, "I": 14, "J": 12, "K": 12, "L": 14}
    )

    months = Reference(ws, min_col=1, min_row=first, max_row=last)
    revenue = LineChart()
    revenue.title = "Revenue by month (BRL)"
    revenue.add_data(Reference(ws, min_col=2, min_row=4, max_row=last), titles_from_data=True)
    revenue.set_categories(months)
    revenue.legend = None
    revenue.y_axis.numFmt = '"R$"#,##0,"k"'
    revenue.y_axis.majorGridlines = None
    revenue.series[0].graphicalProperties.line.solidFill = TEAL
    revenue.series[0].graphicalProperties.line.width = 28000
    revenue.height, revenue.width = 7.5, 17
    _tidy_chart(revenue)
    ws.add_chart(revenue, "N4")

    late = LineChart()
    late.title = "Late delivery rate by month"
    late.add_data(Reference(ws, min_col=10, min_row=4, max_row=last), titles_from_data=True)
    late.set_categories(months)
    late.legend = None
    late.y_axis.numFmt = "0%"
    late.y_axis.majorGridlines = None
    late.series[0].graphicalProperties.line.solidFill = CORAL
    late.series[0].graphicalProperties.line.width = 28000
    late.height, late.width = 7.5, 17
    _tidy_chart(late)
    ws.add_chart(late, "N20")
    return last


def _summary_sheet(wb: Workbook, data: ReviewData, last_month_row: int) -> None:
    ws = wb.active
    ws.title = "Summary"
    _title(
        ws,
        "Olist marketplace: monthly business review",
        f"Built from {data.built_from} on {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC. "
        "Change the month in B4; every figure on this sheet, States and Categories follows it.",
    )
    ws["A4"] = "Month"
    ws["A4"].font = _font(bold=True)
    ws["B4"] = data.month
    ws["B4"].font = _font(bold=True, color="0000FF", size=12)
    ws["B4"].fill = INPUT_FILL
    ws["B4"].alignment = Alignment(horizontal="center")
    ws["B4"].comment = Comment("Pick any month from the list (YYYY-MM).", AUTHOR)
    rng = f"Monthly!$A$5:$A${last_month_row}"
    dv = DataValidation(type="list", formula1=f"={rng}", allow_blank=False)
    dv.error = "Choose a month from the list."
    dv.errorTitle = "Not a reported month"
    ws.add_data_validation(dv)
    dv.add("B4")
    ws["C4"] = '=TEXT(DATE(VALUE(LEFT(B4,4)),VALUE(MID(B4,6,2)),1),"mmmm yyyy")'
    ws["C4"].font = _font(italic=True, color="5A6478")
    ws["A5"] = "Prior month"
    ws["B5"] = '=TEXT(DATE(VALUE(LEFT(B4,4)),VALUE(MID(B4,6,2))-1,1),"yyyy-mm")'
    ws["A6"] = "Same month last year"
    ws["B6"] = '=TEXT(DATE(VALUE(LEFT(B4,4))-1,VALUE(MID(B4,6,2)),1),"yyyy-mm")'
    for cell in ("A5", "A6", "B5", "B6"):
        ws[cell].font = _font(color="5A6478")
        ws[cell].alignment = Alignment(horizontal="center") if cell.startswith("B") else Alignment()

    _header(ws, 8, ["Measure", "This month", "Prior month", "Change", "Same month last year", "Change on last year"])
    # label, Monthly column, value format, change kind
    rows = [
        ("Revenue (BRL)", "B", BRL, "ratio"),
        ("Orders", "C", COUNT, "ratio"),
        ("Customers", "D", COUNT, "ratio"),
        ("Average order value (BRL)", "I", BRL2, "ratio"),
        ("Late delivery rate", "J", PCT, "points"),
        ("Average review score", "K", SCORE, "diff"),
    ]
    first = 9
    for i, (label, col, fmt, kind) in enumerate(rows):
        r = first + i
        ws.cell(row=r, column=1, value=label).font = _font(bold=True)
        for c, key in ((2, "$B$4"), (3, "$B$5"), (5, "$B$6")):
            cell = ws.cell(
                row=r,
                column=c,
                value=f"=IFERROR(INDEX(Monthly!${col}$5:${col}${last_month_row},"
                f'MATCH({key},Monthly!$A$5:$A${last_month_row},0)),"n/a")',
            )
            cell.number_format = fmt
            cell.font = _font()
        for c, base in ((4, "C"), (6, "E")):
            if kind == "ratio":
                formula, num_fmt = f'=IFERROR(B{r}/{base}{r}-1,"n/a")', CHANGE
            elif kind == "points":
                formula, num_fmt = f'=IFERROR((B{r}-{base}{r})*100,"n/a")', POINTS
            else:
                formula, num_fmt = f'=IFERROR(B{r}-{base}{r},"n/a")', SCORE_CHANGE
            cell = ws.cell(row=r, column=c, value=formula)
            cell.number_format = num_fmt
            cell.font = _font(bold=True)
        for c in range(1, 7):
            ws.cell(row=r, column=c).border = Border(bottom=THIN)
    last = first + len(rows) - 1
    # Green is good news, red bad: for the late delivery rate a rise is bad.
    good, bad = _font(bold=True, color="1A7F37"), _font(bold=True, color=CORAL)
    for col in ("D", "F"):
        up_is_good = f"{col}{first}:{col}{first + 3} {col}{last}"
        ws.conditional_formatting.add(up_is_good, CellIsRule(operator="greaterThan", formula=["0"], font=good))
        ws.conditional_formatting.add(up_is_good, CellIsRule(operator="lessThan", formula=["0"], font=bad))
        late_cell = f"{col}{first + 4}"
        ws.conditional_formatting.add(late_cell, CellIsRule(operator="greaterThan", formula=["0"], font=bad))
        ws.conditional_formatting.add(late_cell, CellIsRule(operator="lessThan", formula=["0"], font=good))

    notes = [
        "How to read it",
        "Revenue is items plus freight on orders that were not cancelled. Orders exclude cancelled and unavailable "
        "orders.",
        "The late delivery rate is late orders over delivered orders; its change is in percentage points.",
        "Blue figures on Monthly and the Data sheets come from the warehouse; everything else is a formula.",
        "Months with fewer than 500 orders are left out: the public extract has a gap in late 2016 and ends in "
        "September 2018.",
    ]
    for i, text in enumerate(notes):
        cell = ws.cell(row=last + 2 + i, column=1, value=text)
        cell.font = _font(bold=(i == 0), size=9, color=INK if i == 0 else "5A6478")
    _widths(ws, {"A": 28, "B": 16, "C": 16, "D": 13, "E": 20, "F": 18})
    ws.sheet_view.showGridLines = False


def _data_sheet(wb: Workbook, name: str, frame, columns: list[str], formats: dict[str, str]) -> str:
    ws = wb.create_sheet(name)
    _header(ws, 1, columns)
    for r, values in enumerate(frame[columns].itertuples(index=False), start=2):
        for c, value in enumerate(values, start=1):
            cell = ws.cell(row=r, column=c, value=value)
            cell.font = _font(color="0000FF" if c > 2 else "000000")
            fmt = formats.get(columns[c - 1])
            if fmt:
                cell.number_format = fmt
    ws.freeze_panes = "A2"
    for c in range(1, len(columns) + 1):
        ws.column_dimensions[get_column_letter(c)].width = 16
    ws.sheet_state = "visible"
    return f"$2:${len(frame) + 1}"


def _sumifs(sheet: str, value_col: str, key_col: str, key: str, n: int, extra: str = "") -> str:
    return f"SUMIFS('{sheet}'!${value_col}$2:${value_col}${n + 1},'{sheet}'!$A$2:$A${n + 1},{key}{extra})"


def _states_sheet(wb: Workbook, data: ReviewData) -> None:
    n = len(data.states)
    _data_sheet(
        wb,
        "Data States",
        data.states,
        ["month", "state", "revenue", "orders", "customers", "delivered", "late", "reviewed", "review_points"],
        {"revenue": BRL},
    )
    ws = wb.create_sheet("States", 1)
    _title(ws, "Customer states", "For the month chosen on Summary. States are listed by revenue over all months.")
    ws["A3"] = '="Month: "&Summary!$C$4'
    ws["A3"].font = _font(bold=True, color=TEAL)
    _header(
        ws,
        5,
        [
            "State",
            "Revenue (BRL)",
            "Share of revenue",
            "Orders",
            "Delivered",
            "Late",
            "Late delivery rate",
            "Reviewed",
            "Average review score",
            "Rank by revenue",
        ],
    )
    order = data.states.groupby("state")["revenue"].sum().sort_values(ascending=False).index.tolist()
    first = 6
    last = first + len(order) - 1
    cols = {"B": "C", "D": "D", "E": "F", "F": "G", "H": "H"}  # sheet column -> Data States column
    for i, state in enumerate(order):
        r = first + i
        ws.cell(row=r, column=1, value=state).font = _font(bold=True)
        for target, source in cols.items():
            extra = f",'Data States'!$B$2:$B${n + 1},$A{r}"
            ws[f"{target}{r}"] = "=" + _sumifs("Data States", source, "A", "Summary!$B$4", n, extra)
        ws[f"I{r}"] = f'=IFERROR({_sumifs("Data States", "I", "A", "Summary!$B$4", n, extra)}/H{r},"")'
        ws[f"C{r}"] = f"=IFERROR(B{r}/SUM($B${first}:$B${last}),0)"
        ws[f"G{r}"] = f'=IFERROR(F{r}/E{r},"")'
        ws[f"J{r}"] = f"=RANK(B{r},$B${first}:$B${last})"
        for col, fmt in zip("BCDEFGHIJ", [BRL, PCT, COUNT, COUNT, COUNT, PCT, COUNT, SCORE, "0"], strict=True):
            ws[f"{col}{r}"].number_format = fmt
            ws[f"{col}{r}"].font = _font()
        if i % 2:
            for c in range(1, 11):
                ws.cell(row=r, column=c).fill = BAND_FILL
    total = last + 1
    ws[f"A{total}"] = "All states"
    for col in "BDEFH":
        ws[f"{col}{total}"] = f"=SUM({col}{first}:{col}{last})"
    ws[f"C{total}"] = f"=SUM(C{first}:C{last})"
    ws[f"G{total}"] = f'=IFERROR(F{total}/E{total},"")'
    for col, fmt in zip("BCDEFGH", [BRL, PCT, COUNT, COUNT, COUNT, PCT, COUNT], strict=True):
        ws[f"{col}{total}"].number_format = fmt
    for c in range(1, 11):
        ws.cell(row=total, column=c).font = _font(bold=True)
        ws.cell(row=total, column=c).border = Border(top=Side(style="medium", color=INK))
    # A state's late rate well above the marketplace's for the month stands out.
    ws.conditional_formatting.add(
        f"G{first}:G{last}",
        FormulaRule(
            formula=[f"AND(ISNUMBER(G{first}),E{first}>=100,G{first}>$G${total}*1.5)"],
            font=_font(bold=True, color=CORAL),
        ),
    )
    ws[f"A{total + 2}"] = (
        "Red late rates are 1.5 times the marketplace rate or more, in states with at least 100 "
        "delivered orders that month."
    )
    ws[f"A{total + 2}"].font = _font(size=9, italic=True, color="5A6478")
    ws.freeze_panes = "B6"
    _widths(ws, {"A": 11, "B": 16, "C": 12, "D": 10, "E": 11, "F": 9, "G": 12, "H": 11, "I": 12, "J": 10})

    chart = BarChart()
    chart.type = "bar"
    chart.title = "Revenue by state, chosen month (BRL)"
    top = min(last, first + 9)
    chart.add_data(Reference(ws, min_col=2, min_row=5, max_row=top), titles_from_data=True)
    chart.set_categories(Reference(ws, min_col=1, min_row=first, max_row=top))
    chart.legend = None
    chart.y_axis.numFmt = '"R$"#,##0,"k"'
    chart.y_axis.majorGridlines = None
    chart.x_axis.scaling.orientation = "maxMin"
    chart.series[0].graphicalProperties.solidFill = TEAL
    chart.series[0].graphicalProperties.line.solidFill = TEAL
    chart.height, chart.width = 8, 15
    _tidy_chart(chart)
    ws.add_chart(chart, "L5")


def _categories_sheet(wb: Workbook, data: ReviewData, top_n: int = 20) -> None:
    n = len(data.categories)
    _data_sheet(wb, "Data Categories", data.categories, ["month", "category", "revenue", "items"], {"revenue": BRL})
    ws = wb.create_sheet("Categories", 2)
    _title(
        ws,
        "Product categories",
        f"The {top_n} largest categories over all months, for the month chosen on Summary and the month before.",
    )
    ws["A3"] = '="Month: "&Summary!$C$4'
    ws["A3"].font = _font(bold=True, color=TEAL)
    _header(ws, 5, ["Category", "Revenue (BRL)", "Prior month (BRL)", "Change", "Items sold", "Share of revenue"])
    order = data.categories.groupby("category")["revenue"].sum().sort_values(ascending=False).head(top_n).index.tolist()
    first = 6
    for i, category in enumerate(order):
        r = first + i
        ws.cell(row=r, column=1, value=category.replace("_", " ")).font = _font(bold=True)
        key = f",'Data Categories'!$B$2:$B${n + 1},\"{category}\""
        ws[f"B{r}"] = "=" + _sumifs("Data Categories", "C", "A", "Summary!$B$4", n, key)
        ws[f"C{r}"] = "=" + _sumifs("Data Categories", "C", "A", "Summary!$B$5", n, key)
        ws[f"D{r}"] = f'=IFERROR(B{r}/C{r}-1,"n/a")'
        ws[f"E{r}"] = "=" + _sumifs("Data Categories", "D", "A", "Summary!$B$4", n, key)
        ws[f"F{r}"] = f"=IFERROR(B{r}/$B${first + len(order) + 1},0)"
        for col, fmt in zip("BCDEF", [BRL, BRL, CHANGE, COUNT, PCT], strict=True):
            ws[f"{col}{r}"].number_format = fmt
            ws[f"{col}{r}"].font = _font()
        if i % 2:
            for c in range(1, 7):
                ws.cell(row=r, column=c).fill = BAND_FILL
    last = first + len(order) - 1
    other, total = last + 1, last + 2
    ws[f"A{other}"] = "All other categories"
    ws[f"B{other}"] = f"=B{total}-SUM(B{first}:B{last})"
    ws[f"C{other}"] = f"=C{total}-SUM(C{first}:C{last})"
    ws[f"D{other}"] = f'=IFERROR(B{other}/C{other}-1,"n/a")'
    ws[f"E{other}"] = f"=E{total}-SUM(E{first}:E{last})"
    ws[f"F{other}"] = f"=IFERROR(B{other}/$B${total},0)"
    ws[f"A{total}"] = "All categories"
    ws[f"B{total}"] = "=" + _sumifs("Data Categories", "C", "A", "Summary!$B$4", n)
    ws[f"C{total}"] = "=" + _sumifs("Data Categories", "C", "A", "Summary!$B$5", n)
    ws[f"D{total}"] = f'=IFERROR(B{total}/C{total}-1,"n/a")'
    ws[f"E{total}"] = "=" + _sumifs("Data Categories", "D", "A", "Summary!$B$4", n)
    ws[f"F{total}"] = f"=IFERROR(B{total}/$B${total},0)"
    for r in (other, total):
        for col, fmt in zip("BCDEF", [BRL, BRL, CHANGE, COUNT, PCT], strict=True):
            ws[f"{col}{r}"].number_format = fmt
        for c in range(1, 7):
            ws.cell(row=r, column=c).font = _font(bold=(r == total))
    for c in range(1, 7):
        ws.cell(row=total, column=c).border = Border(top=Side(style="medium", color=INK))
    ws.conditional_formatting.add(
        f"D{first}:D{other}", CellIsRule(operator="greaterThan", formula=["0.1"], font=_font(color="1A7F37"))
    )
    ws.conditional_formatting.add(
        f"D{first}:D{other}", CellIsRule(operator="lessThan", formula=["-0.1"], font=_font(color=CORAL))
    )
    ws[f"A{total + 2}"] = (
        "Category revenue is item price plus freight on items of orders that were not cancelled. "
        "Changes beyond 10% either way are coloured."
    )
    ws[f"A{total + 2}"].font = _font(size=9, italic=True, color="5A6478")
    ws.freeze_panes = "B6"
    _widths(ws, {"A": 30, "B": 16, "C": 17, "D": 11, "E": 11, "F": 13})


def _sellers_sheet(wb: Workbook, data: ReviewData, top_n: int = 30) -> None:
    ws = wb.create_sheet("Sellers", 3)
    std = data.standards
    _title(
        ws,
        "Sellers at risk",
        "Sellers failing two or more marketplace standards over their whole history, largest revenue first.",
    )
    ws["A4"], ws["A5"], ws["A6"], ws["A7"] = (
        "Late shipment rate above",
        "Late delivery rate above",
        "Negative review rate above",
        "Cancellation rate above",
    )
    values = [
        std["max_late_shipment_rate"],
        std["max_late_delivery_rate"],
        std["max_negative_review_rate"],
        std["max_cancellation_rate"],
    ]
    for i, value in enumerate(values):
        cell = ws.cell(row=4 + i, column=2, value=value)
        cell.number_format = PCT
        cell.font = _font(color="0000FF")
        cell.fill = INPUT_FILL
        ws.cell(row=4 + i, column=1).font = _font(size=9)
    ws["C4"] = "Standards from dbt_project.yml (seller_standards). Edit them here to test other thresholds."
    ws["C4"].font = _font(size=9, italic=True, color="5A6478")
    head = 9
    _header(
        ws,
        head,
        [
            "Seller",
            "City",
            "State",
            "Revenue (BRL)",
            "Orders",
            "Late shipment rate",
            "Late delivery rate",
            "Negative review rate",
            "Cancellation rate",
            "Standards failed",
        ],
    )
    rows = data.sellers_at_risk.head(top_n)
    first = head + 1
    for i, s in enumerate(rows.itertuples(index=False)):
        r = first + i
        ws[f"A{r}"] = s.seller_id[:12] + "…"
        ws[f"A{r}"].comment = Comment(s.seller_id, AUTHOR)
        ws[f"B{r}"], ws[f"C{r}"], ws[f"D{r}"], ws[f"E{r}"] = s.seller_city, s.seller_state, s.revenue, s.orders
        # raw counts sit in hidden helper columns L to S so the rates stay formulas
        raw = [
            s.shipped_orders,
            s.late_shipped_orders,
            s.delivered_orders,
            s.late_delivered_orders,
            s.reviewed_orders,
            s.negative_reviews,
            s.cancelled_orders,
            s.orders,
        ]
        for c, value in enumerate(raw, start=12):
            ws.cell(row=r, column=c, value=int(value)).font = _font(color="0000FF")
        ws[f"F{r}"] = f'=IFERROR(M{r}/L{r},"")'
        ws[f"G{r}"] = f'=IFERROR(O{r}/N{r},"")'
        ws[f"H{r}"] = f'=IFERROR(Q{r}/P{r},"")'
        ws[f"I{r}"] = f'=IFERROR(R{r}/S{r},"")'
        ws[f"J{r}"] = f"=(N(F{r})>$B$4)+(N(G{r})>$B$5)+(N(H{r})>$B$6)+(N(I{r})>$B$7)"
        for col, fmt in zip("DEFGHIJ", [BRL, COUNT, PCT, PCT, PCT, PCT, "0"], strict=True):
            ws[f"{col}{r}"].number_format = fmt
        for c in range(1, 11):
            ws.cell(row=r, column=c).font = _font(color="0000FF" if c in (4, 5) else "000000")
    last = first + len(rows) - 1
    for col, limit in zip("FGHI", ["$B$4", "$B$5", "$B$6", "$B$7"], strict=True):
        ws.conditional_formatting.add(
            f"{col}{first}:{col}{last}",
            FormulaRule(
                formula=[f"AND(ISNUMBER({col}{first}),{col}{first}>{limit})"], font=_font(bold=True, color=CORAL)
            ),
        )
    labels = [
        "Shipped",
        "Shipped late",
        "Delivered",
        "Delivered late",
        "Reviewed",
        "Negative reviews",
        "Cancelled",
        "Orders (all)",
    ]
    _header(ws, head, labels, start_col=12)
    for c in range(12, 20):
        ws.column_dimensions[get_column_letter(c)].outlineLevel = 1
        ws.column_dimensions[get_column_letter(c)].width = 11
    ws.column_dimensions.group("L", "S", hidden=True)
    total_risk = data.seller_counts.set_index("standing")
    n_risk = int(total_risk.loc["at risk", "sellers"]) if "at risk" in total_risk.index else 0
    ws[f"A{last + 2}"] = (
        f"Showing the {len(rows)} largest of {n_risk} sellers at risk. Rates above a standard are "
        "red; the counts behind them are in the grouped columns L to S."
    )
    ws[f"A{last + 2}"].font = _font(size=9, italic=True, color="5A6478")
    ws.freeze_panes = f"B{first}"
    _widths(ws, {"A": 16, "B": 20, "C": 7, "D": 15, "E": 9, "F": 12, "G": 12, "H": 12, "I": 12, "J": 11})


def _about_sheet(wb: Workbook, data: ReviewData) -> None:
    ws = wb.create_sheet("About")
    _title(ws, "About this workbook", "How it is built and what each figure means.")
    lines = [
        (
            "Source",
            f"The Olist dbt warehouse ({data.built_from}): fct_orders, fct_order_items and mart_seller_scorecard.",
        ),
        (
            "Built by",
            "reporting/business_review.py, run by the business-review GitHub Actions workflow after the "
            "warehouse is built and tested.",
        ),
        (
            "Revenue",
            "Items plus freight on orders that were not cancelled, in Brazilian reais (BRL). Same as the dbt "
            "semantic layer metric 'revenue'.",
        ),
        ("Orders", "Orders that were not cancelled or unavailable (metric 'orders')."),
        (
            "Customers",
            "Distinct people who placed an order in the month (customer_unique_id), including orders "
            "later cancelled, as the semantic layer counts them.",
        ),
        (
            "Late delivery rate",
            "Delivered orders that arrived after the date promised at purchase, over delivered orders.",
        ),
        ("Average review score", "Mean of the 1 to 5 review score over orders with a review."),
        ("Months", "A month is included when it has at least 500 orders: January 2017 to August 2018."),
        ("Colour code", "Blue text: values from the warehouse. Black: formulas. Yellow fill: inputs you may change."),
    ]
    for i, (k, v) in enumerate(lines, start=4):
        ws.cell(row=i, column=1, value=k).font = _font(bold=True)
        cell = ws.cell(row=i, column=2, value=v)
        cell.font = _font()
        cell.alignment = Alignment(wrap_text=True, vertical="top")
        ws.row_dimensions[i].height = 30
    _widths(ws, {"A": 22, "B": 95})


def build_workbook(data: ReviewData, path) -> None:
    wb = Workbook()
    last_month_row = _monthly_sheet(wb, data)
    _summary_sheet(wb, data, last_month_row)
    wb.move_sheet("Summary", offset=-wb.index(wb["Summary"]))
    _states_sheet(wb, data)
    _categories_sheet(wb, data)
    _sellers_sheet(wb, data)
    _about_sheet(wb, data)
    # Monthly sits after the analysis sheets, the raw data last.
    for name, position in (("Monthly", 5), ("About", 6)):
        wb.move_sheet(name, offset=position - wb.index(wb[name]))
    wb.properties.title = f"Olist monthly business review, {month_label(data.month)}"
    wb.properties.creator = AUTHOR
    wb.properties.lastModifiedBy = AUTHOR
    for ws in wb.worksheets:  # print one page wide, landscape
        ws.page_setup.orientation = "landscape"
        ws.page_setup.fitToWidth = 1
        ws.page_setup.fitToHeight = 0
        ws.sheet_properties.pageSetUpPr.fitToPage = True
    wb.active = 0
    wb.calculation.fullCalcOnLoad = True  # Excel computes every formula when the file opens
    wb.save(path)
