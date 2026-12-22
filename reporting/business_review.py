"""Build the monthly business review: an Excel workbook and a PowerPoint deck from the warehouse marts.

    python -m reporting.business_review                    # the latest complete month
    python -m reporting.business_review --month 2018-03    # any reported month

Both files land in reports/ (ignored by git). The business-review workflow runs this after the warehouse is
built and tested and publishes the files to the repository's business-review release.
"""

from __future__ import annotations

import argparse
from pathlib import Path

from .data import load
from .deck import build_deck
from .workbook import build_workbook

ROOT = Path(__file__).resolve().parents[1]


def main(argv: list[str] | None = None) -> list[Path]:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--warehouse", type=Path, default=ROOT / "olist.duckdb")
    parser.add_argument("--month", help="YYYY-MM; defaults to the latest complete month")
    parser.add_argument("--out", type=Path, default=ROOT / "reports")
    args = parser.parse_args(argv)

    data = load(args.warehouse, args.month, ROOT / "dbt_project.yml")
    args.out.mkdir(parents=True, exist_ok=True)
    workbook = args.out / f"olist_business_review_{data.month}.xlsx"
    deck = args.out / f"olist_business_review_{data.month}.pptx"
    build_workbook(data, workbook)
    build_deck(data, deck)
    for path in (workbook, deck):
        print(f"wrote {path.relative_to(ROOT) if path.is_relative_to(ROOT) else path}")
    return [workbook, deck]


if __name__ == "__main__":
    main()
