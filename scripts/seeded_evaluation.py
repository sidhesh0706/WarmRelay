"""Generate the independent synthetic Scenario Lab benchmark. No network or AWS I/O."""
import json
from collections import Counter
from itertools import permutations, product
from pathlib import Path
from random import Random

from scripts.scenario_lab import (
    DISRUPTIONS, METRICS, POLICIES, canonical, coverage, digest, disrupted, evaluate, require, validate,
)

SEED = 20261219
ROWS = Path("data/scenario-lab/seeded.jsonl")
REPORT = Path("frontend/src/scenario-lab/seeded.json")
STOCK_PERCENT = (40, 60, 80, 100, 120)


def event(rng, kind, stocks, roads, drivers):
    h = s = value = 0
    if kind in ("closure", "delay"):
        h, s = rng.choice(roads)
        if kind == "delay":
            value = rng.randint(1, 30)
    elif kind == "shortage":
        h = rng.choice([i for i, stock in enumerate(stocks) if stock])
        value = rng.randint(1, stocks[h])
    elif kind == "cancellation":
        h = rng.choice([i for i, v in enumerate(drivers) if v["available"] and v["capacity"] >= 10])
    return {"type": kind, "hub": h, "shelter": s, "value": value}


def generate(seed=SEED):
    """Cross stock, event and staffing strata. Assign arrival order before drawing any outcomes."""
    rng = Random(seed)
    cells = list(product(STOCK_PERCENT, DISRUPTIONS, range(4), range(5)))
    orders = list(permutations(("CRITICAL", "HIGH", "STANDARD")))
    repeats, extra = divmod(len(cells), len(orders))
    arrivals = orders * repeats + rng.sample(orders, extra)
    rng.shuffle(arrivals)
    rows = []
    for i, ((percent, kind, staffing, rep), order) in enumerate(zip(cells, arrivals, strict=True), 1):
        shelters = [{"priority": priority, "demand": rng.choice((10, 20)),
                     "deadline": rng.choice((15, 25, 35, 45, 60))} for priority in order]
        supply = sum(s["demand"] for s in shelters) * percent // 100
        split = rng.randint(max(0, supply - 40), min(40, supply))
        stocks = [split, supply - split]

        # Sample open roads first so closure and delay targets always exist.
        roads = rng.sample(list(product(range(2), range(3))), rng.randint(4, 6))
        routes = [[None] * 3 for _ in range(2)]
        for h, s in roads:
            routes[h][s] = rng.randint(5, 45)

        count = staffing + 1 if staffing < 3 else rng.randint(4, 6)
        if staffing == 0 and rep == 0 and kind != "cancellation":
            count = 0
        drivers = [{"available": True, "capacity": rng.randint(10, 30)} for _ in range(count)]
        for _ in range(rng.randint(max(1, count), 6) - count):
            available = rng.choice((True, False))
            drivers.append({"available": available, "capacity": rng.randint(0, 9 if available else 30)})
        rng.shuffle(drivers)
        rows.append(validate({
            "name": f"Seed {seed} input {i:03d}",
            "hubs": [{"stock": stock} for stock in stocks], "shelters": shelters,
            "routes": routes, "volunteers": drivers,
            "disruption": event(rng, kind, stocks, roads, drivers),
        }))
    require(len({canonical({k: v for k, v in r.items() if k != "name"}) for r in rows}) == len(rows),
            "duplicate operational inputs")
    return rows


def compare(pairs):
    """First policy vs second. A shorter trip sum counts as lower cost even if volumes differ."""
    results = {}
    for metric in METRICS:
        delta = [(a[metric] - b[metric]) * (-1 if metric == "estimatedMinutes" else 1) for a, b in pairs]
        results[metric] = {"wins": sum(d > 0 for d in delta), "ties": delta.count(0),
                           "losses": sum(d < 0 for d in delta)}
    return results


def benchmark(rows):
    pairs, against_cap = [], []
    for row in rows:
        plans = evaluate(row)
        priority = plans["priorityFirst"]
        pairs.append((priority, plans["firstComeFirstServed"]))
        against_cap.append((priority, evaluate(row, legacy_cap=True)["priorityFirst"]))
    return {
        "totals": {policy: {m: sum(pair[i][m] for pair in pairs) for m in METRICS}
                   for i, policy in enumerate(POLICIES)},
        "vsFcfs": compare(pairs),
        "vsLegacyCap": compare(against_cap),
        "legacyMinutes": sum(old["estimatedMinutes"] for _, old in against_cap),
        "equalVolumeAndUrgencyTravel": compare([
            (a, b) for a, b in pairs if all(a[m] == b[m] for m in METRICS[:2])
        ])["estimatedMinutes"],
    }


def report(rows, seed=SEED):
    return {
        "seed": seed, "count": len(rows), "sourceSha256": digest(rows),
        "arrivalCounts": dict(Counter(" ".join(s["priority"] for s in row["shelters"]) for row in rows)),
        "disruptionCounts": dict(Counter(r["disruption"]["type"] for r in rows)),
        "coverage": coverage([{"scenario": r} for r in rows]),
        "baseline": benchmark(rows),
        "scripted": benchmark([disrupted(r, r["disruption"]) for r in rows]),
    }


if __name__ == "__main__":
    inputs = generate()
    summary = json.dumps(report(inputs), indent=2, sort_keys=True) + "\n"
    ROWS.write_text("".join(canonical(row) + "\n" for row in inputs), encoding="utf-8", newline="\n")
    REPORT.write_text(summary, encoding="utf-8", newline="\n")
    print(summary)
