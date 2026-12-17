"""Writes seeds/seller_changes.csv: a SIMULATED change feed for the seller table, so the SCD2 snapshot has history.

The public Olist files are one snapshot with no history. To show how a slowly changing dimension behaves, this script
moves a fixed 3% of sellers to a different city and state in each of two dated batches (2017-06-01 and 2018-01-01),
picking real city/state pairs from other sellers. It is deterministic (seeded), so the file is the same on every run.
The changes are invented; nothing in the findings depends on them.

Usage: python scripts/simulate_seller_changes.py
"""
from __future__ import annotations

import csv
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BATCHES = [(1, "2017-06-01 00:00:00"), (2, "2018-01-01 00:00:00")]
SHARE = 0.03
SEED = 20261216


def main() -> None:
    with open(ROOT / "data" / "raw" / "olist_sellers_dataset.csv", newline="", encoding="utf-8") as fh:
        sellers = list(csv.DictReader(fh))
    places = sorted({(s["seller_city"], s["seller_state"]) for s in sellers})
    rng = random.Random(SEED)
    current = {s["seller_id"]: (s["seller_city"], s["seller_state"]) for s in sellers}
    ids = sorted(current)
    rows = []
    for batch, effective_at in BATCHES:
        for seller_id in rng.sample(ids, int(len(ids) * SHARE)):
            new = rng.choice(places)
            while new == current[seller_id]:
                new = rng.choice(places)
            current[seller_id] = new
            rows.append({"seller_id": seller_id, "seller_city": new[0], "seller_state": new[1],
                         "effective_at": effective_at, "batch": batch})
    rows.sort(key=lambda r: (r["batch"], r["seller_id"]))
    out = ROOT / "seeds" / "seller_changes.csv"
    with open(out, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["seller_id", "seller_city", "seller_state", "effective_at", "batch"])
        w.writeheader()
        w.writerows(rows)
    print(f"{len(rows)} simulated changes for {len({r['seller_id'] for r in rows})} sellers -> {out}")


if __name__ == "__main__":
    main()
