"""Load test for the marketplace API: latency percentiles and throughput under concurrent users.

    python scripts/load_test.py --base http://127.0.0.1:8000 --requests 2000 --concurrency 20

Sends a weighted mix of the requests the app makes (overview figures and trend, sales over time and by breakdown,
the order list and one order, the seller scorecard and one seller, reviews and review search, the metric store and
the delivery what-if) from N concurrent clients, half of them with a state filter, picking real order and seller ids
from the API itself. Reports p50, p95 and p99 latency per endpoint and overall, throughput, and any non-200 responses.
Exits non-zero if any request failed or the overall p95 is above --max-p95-ms, so it can gate CI.
"""

from __future__ import annotations

import argparse
import asyncio
import random
import statistics
import sys
import time
from collections import defaultdict

import httpx

STATES = ["SP", "RJ", "MG", "RS", "PR", "BA"]


def pct(values: list[float], p: float) -> float:
    if not values:
        return float("nan")
    ordered = sorted(values)
    k = max(0, min(len(ordered) - 1, round(p / 100 * (len(ordered) - 1))))
    return ordered[k]


async def discover(client: httpx.AsyncClient) -> tuple[list[str], list[str]]:
    orders = (await client.get("/api/orders", params={"page_size": 100})).json()
    sellers = (await client.get("/api/sellers/scorecard", params={"page_size": 100})).json()
    order_ids = sorted({o["order_id"] for o in orders["items"]})
    seller_ids = sorted({s["seller_id"] for s in sellers["items"]})
    if not order_ids or not seller_ids:
        raise SystemExit("no orders or sellers returned")
    return order_ids, seller_ids


QUESTIONS = ["o%20produto%20n%C3%A3o%20chegou", "entrega%20atrasada", "produto%20com%20defeito",
             "veio%20diferente%20do%20anunciado", "rel%C3%B3gio", "superou%20minhas%20expectativas"]


def plan(orders: list[str], sellers: list[str], n: int, seed: int) -> list[tuple[str, str]]:
    """(label, path) pairs: a fixed, seeded mix so runs are comparable."""
    rng = random.Random(seed)

    def f() -> str:  # the global filters: half the requests are for one state
        return f"state={rng.choice(STATES)}" if rng.random() < 0.5 else ""

    mix = [
        ("overview kpis", lambda: f"/api/overview/kpis?{f()}", 3),
        ("overview trend", lambda: f"/api/overview/trend?{f()}", 2),
        ("sales series", lambda: f"/api/sales/timeseries?{f()}", 1),
        ("sales breakdown", lambda: f"/api/sales/breakdown?{f()}", 1),
        ("order list", lambda: f"/api/orders?page={rng.randint(1, 20)}&{f()}", 2),
        ("one order", lambda: f"/api/orders/{rng.choice(orders)}", 2),
        ("scorecard", lambda: f"/api/sellers/scorecard?{f()}", 1),
        ("one seller", lambda: f"/api/sellers/{rng.choice(sellers)}", 1),
        ("reviews", lambda: f"/api/reviews/summary?{f()}", 1),
        ("ask reviews", lambda: f"/api/reviews/ask?q={rng.choice(QUESTIONS)}&{f()}", 1),
        ("metric values", lambda: "/api/metrics/revenue/values", 1),
        ("what-if", lambda: f"/api/whatif/delivery?shift_days={rng.randint(-5, 5)}", 1),
    ]
    weights = [w for _, _, w in mix]
    out = []
    for _ in range(n):
        label, path, _ = rng.choices(mix, weights=weights)[0]
        out.append((label, path()))
    return out


async def run(base: str, n: int, concurrency: int, seed: int) -> dict:
    limits = httpx.Limits(max_connections=concurrency, max_keepalive_connections=concurrency)
    async with httpx.AsyncClient(base_url=base, timeout=30, limits=limits) as client:
        orders, sellers = await discover(client)
        work = plan(orders, sellers, n, seed)
        for _ in range(min(20, n)):  # warm the caches and connections; not measured
            await client.get("/api/overview/kpis")

        queue: asyncio.Queue[tuple[str, str]] = asyncio.Queue()
        for item in work:
            queue.put_nowait(item)
        latencies: dict[str, list[float]] = defaultdict(list)
        failures: dict[str, int] = defaultdict(int)

        async def worker() -> None:
            while True:
                try:
                    label, path = queue.get_nowait()
                except asyncio.QueueEmpty:
                    return
                t0 = time.perf_counter()
                try:
                    r = await client.get(path)
                    ok = r.status_code == 200
                except httpx.HTTPError:
                    ok = False
                ms = (time.perf_counter() - t0) * 1000
                latencies[label].append(ms)
                if not ok:
                    failures[label] += 1

        start = time.perf_counter()
        await asyncio.gather(*(worker() for _ in range(concurrency)))
        elapsed = time.perf_counter() - start
    return {"latencies": latencies, "failures": failures, "elapsed": elapsed, "n": n}


def report(result: dict, concurrency: int) -> tuple[float, int]:
    lat, fail = result["latencies"], result["failures"]
    every = [v for vs in lat.values() for v in vs]
    print(
        f"{result['n']} requests, {concurrency} concurrent clients, {result['elapsed']:.1f} s, "
        f"{result['n'] / result['elapsed']:.0f} requests/s"
    )
    print(f"{'endpoint':<17}{'count':>7}{'p50 ms':>9}{'p95 ms':>9}{'p99 ms':>9}{'errors':>8}")
    for label in sorted(lat):
        vs = lat[label]
        print(
            f"{label:<17}{len(vs):>7}{statistics.median(vs):>9.1f}{pct(vs, 95):>9.1f}{pct(vs, 99):>9.1f}"
            f"{fail.get(label, 0):>8}"
        )
    p95 = pct(every, 95)
    errors = sum(fail.values())
    print(f"{'all':<17}{len(every):>7}{statistics.median(every):>9.1f}{p95:>9.1f}{pct(every, 99):>9.1f}{errors:>8}")
    return p95, errors


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--base", default="http://127.0.0.1:8000")
    ap.add_argument("--requests", type=int, default=2000)
    ap.add_argument("--concurrency", type=int, default=20)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--max-p95-ms", type=float, default=None, help="fail if the overall p95 is above this")
    args = ap.parse_args()
    result = asyncio.run(run(args.base, args.requests, args.concurrency, args.seed))
    p95, errors = report(result, args.concurrency)
    if errors:
        sys.exit(f"{errors} request(s) failed")
    if args.max_p95_ms is not None and p95 > args.max_p95_ms:
        sys.exit(f"p95 {p95:.1f} ms is above the {args.max_p95_ms:.0f} ms budget")


if __name__ == "__main__":
    main()
