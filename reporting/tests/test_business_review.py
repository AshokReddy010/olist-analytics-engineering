"""Tests for the monthly business review. They run against the real warehouse, which CI builds first."""

from __future__ import annotations

import csv
import itertools
import shutil
import subprocess
from pathlib import Path

import pytest
from openpyxl import load_workbook
from pptx import Presentation

from reporting.business_review import main
from reporting.data import load, shift_month

ROOT = Path(__file__).resolve().parents[2]
WAREHOUSE = ROOT / "olist.duckdb"

pytestmark = pytest.mark.skipif(not WAREHOUSE.exists(), reason="build the warehouse first")


@pytest.fixture(scope="module")
def data():
    return load(WAREHOUSE, None, ROOT / "dbt_project.yml")


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    out = tmp_path_factory.mktemp("review")
    workbook, deck = main(["--warehouse", str(WAREHOUSE), "--out", str(out)])
    return workbook, deck


def test_months_are_contiguous_and_complete(data):
    months = data.months
    assert months[0] == "2017-01" and months[-1] == "2018-08"
    for before, after in itertools.pairwise(months):
        assert shift_month(before, 1) == after, f"gap between {before} and {after}"
    assert data.month == months[-1]


def test_breakdowns_reconcile_to_the_monthly_totals(data):
    by_state = data.states.groupby("month")[["revenue", "orders", "delivered", "late"]].sum()
    monthly = data.monthly.set_index("month")
    for col in ("orders", "delivered", "late"):
        assert (by_state[col] == monthly[col]).all(), col
    assert (by_state["revenue"] - monthly["revenue"]).abs().max() < 0.05
    by_category = data.categories.groupby("month")["revenue"].sum()
    assert (by_category - monthly["revenue"]).abs().max() < 1.0, "category revenue should equal order revenue"


def test_unknown_month_is_refused():
    with pytest.raises(ValueError, match="not a reported month"):
        load(WAREHOUSE, "2016-11", ROOT / "dbt_project.yml")


def test_workbook_is_a_model_not_a_paste(built):
    wb = load_workbook(built[0])
    assert wb.sheetnames[:4] == ["Summary", "States", "Categories", "Sellers"]
    summary = wb["Summary"]
    assert summary["B4"].value == "2018-08"
    for row in range(9, 15):
        for col in "BCDEF":
            value = summary[f"{col}{row}"].value
            assert isinstance(value, str) and value.startswith("="), f"Summary!{col}{row} should be a formula"
    assert summary.data_validations.dataValidation, "the month should be a drop-down"
    assert wb.properties.creator == "Ashok Reddy Bhimavarapu"


def test_deck_titles_are_computed_from_the_data(built, data):
    prs = Presentation(built[1])
    assert len(prs.slides) == 8
    titles = [next(s.text for s in slide.shapes if s.name == "Title") for slide in list(prs.slides)[1:]]
    revenue = data.row(data.month)["revenue"]
    assert f"R${revenue / 1000:.0f}k" in titles[0]
    for slide in prs.slides:
        for shape in slide.shapes:
            if shape.has_text_frame:
                assert "nan" not in shape.text_frame.text.lower().split(), shape.name


@pytest.mark.skipif(shutil.which("soffice") is None, reason="LibreOffice is needed to recalculate the workbook")
def test_changing_the_month_recalculates_every_sheet(built, data, tmp_path):
    month = "2018-03"
    wb = load_workbook(built[0])
    wb["Summary"]["B4"] = month
    path = tmp_path / "changed.xlsx"
    wb.save(path)
    subprocess.run(
        [
            "soffice",
            "--headless",
            "--convert-to",
            "csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,-1",
            "--outdir",
            str(tmp_path),
            str(path),
        ],
        check=True,
        capture_output=True,
        timeout=180,
    )

    def sheet(name):
        with open(tmp_path / f"changed-{name}.csv", encoding="utf-8") as fh:
            return list(csv.reader(fh))

    summary = {row[0]: row for row in sheet("Summary") if row}
    expected = data.row(month)
    assert float(summary["Revenue (BRL)"][1]) == pytest.approx(float(expected["revenue"]), abs=0.01)
    assert int(float(summary["Orders"][1])) == int(expected["orders"])
    late = float(summary["Late delivery rate"][1].rstrip("%")) / 100
    assert late == pytest.approx(expected["late"] / expected["delivered"], abs=1e-9)
    prior = data.row(shift_month(month, -1))
    assert float(summary["Revenue (BRL)"][2]) == pytest.approx(float(prior["revenue"]), abs=0.01)
    states = {row[0]: row for row in sheet("States") if row}
    assert float(states["All states"][1]) == pytest.approx(float(expected["revenue"]), abs=0.05)
    categories = {row[0]: row for row in sheet("Categories") if row}
    assert float(categories["All categories"][1]) == pytest.approx(float(expected["revenue"]), abs=1.0)
    for name in ("Summary", "States", "Categories", "Sellers"):
        flat = ",".join(",".join(r) for r in sheet(name))
        for error in ("#VALUE!", "#REF!", "#NAME?", "#DIV/0!", "#N/A", "Err:"):
            assert error not in flat, f"{error} on {name}"
