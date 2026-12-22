"""Check a fresh run of the R study against the committed results.

    python analysis/delivery_reviews/check_results.py [--baseline path/to/results.json]

The study writes results.json. CI keeps a copy of the committed one, reruns the study from a freshly built
warehouse and runs this check: the headline figures must match within a small tolerance, so a change to the models
that moves the findings fails the build instead of leaving the write-up stale. The bootstrap intervals are seeded,
but floating point can differ between machines, hence the tolerance.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent

# figure -> absolute tolerance
TOLERANCE = {
    "orders": 0,
    "sellers": 0,
    "late_share": 1e-6,
    "raw_gap": 1e-4,
    "negative_gap": 1e-4,
    "effect_controls": 1e-3,
    "effect_within_seller": 1e-3,
    "odds_ratio_negative": 1e-2,
    "ame_negative": 1e-3,
    "monthly_r2": 1e-3,
}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--baseline", type=Path, help="committed results.json to compare with")
    parser.add_argument("--fresh", type=Path, default=HERE / "results.json")
    args = parser.parse_args(argv)
    fresh = json.loads(args.fresh.read_text())

    problems = []
    # The findings the write-up states must hold whatever the baseline.
    if not fresh["effect_within_seller"] < -1.0:
        problems.append("the within-seller effect is no longer more than a star")
    low, high = fresh["effect_within_seller_ci"]
    if not high < 0:
        problems.append("the within-seller interval now includes zero")
    if not fresh["odds_ratio_negative"] > 1:
        problems.append("late orders are no longer more likely to get a negative review")

    if args.baseline:
        base = json.loads(args.baseline.read_text())
        for key, tol in TOLERANCE.items():
            if not math.isclose(fresh[key], base[key], rel_tol=0, abs_tol=tol):
                problems.append(f"{key}: committed {base[key]}, fresh run {fresh[key]}")

    for p in problems:
        print(f"FAIL {p}")
    if not problems:
        print(
            f"OK: {fresh['orders']:,} orders, within-seller effect {fresh['effect_within_seller']:.2f} stars "
            f"({low:.2f} to {high:.2f})"
        )
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
