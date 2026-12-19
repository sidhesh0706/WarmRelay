"""Independent route-mask oracle for the fixed 2 x 3 lab, without allocator helpers."""
import json
import unittest
from collections import Counter
from itertools import permutations
from pathlib import Path

from scripts.scenario_lab import disrupted, evaluate
from scripts.seeded_evaluation import REPORT, ROWS, generate, report

ROOT = Path(__file__).resolve().parents[1]


def oracle(row, order):
    # A fixed-length, sorted list of served (urgency, cutoff) pairs with
    # missing trips last is equivalent to lexicographic tier maximization.
    ranks = ("CRITICAL", "HIGH", "STANDARD")
    places = row["shelters"]
    limit = sum(v["available"] and v["capacity"] >= 10 for v in row["volunteers"])
    supply = [h["stock"] for h in row["hubs"]]
    demand = [s["demand"] for s in places]
    roads = [(h, s, eta) for h, routes in enumerate(row["routes"]) for s, eta in enumerate(routes)
             if eta is not None and 0 < eta <= places[s]["deadline"]]

    def route_key(edge):
        h, s, eta = edge
        return ranks.index(places[s]["priority"]), places[s]["deadline"], eta, s, h

    choices = []
    for mask in range(1 << len(roads)):
        if mask.bit_count() > limit:
            continue
        trips = [edge for i, edge in enumerate(roads) if mask & (1 << i)]
        if any(10 * sum(h == i for h, _, _ in trips) > n for i, n in enumerate(supply)):
            continue
        if any(10 * sum(s == j for _, s, _ in trips) > n for j, n in enumerate(demand)):
            continue
        keys = sorted(map(route_key, trips))
        served = [k[:2] for k in keys] + [(3, 0)] * (6 - len(keys))
        choices.append((served, sum(k[2] for k in keys), keys))
    priority = [(h, s, eta) for _, _, eta, s, h in min(choices)[2]]

    fcfs = []
    for s in order:
        for eta, h in sorted((t, h) for h, j, t in roads if j == s):
            if len(fcfs) < limit and supply[h] >= 10 and demand[s] >= 10:
                fcfs.append((h, s, eta))
                supply[h] -= 10
                demand[s] -= 10
    return {"priorityFirst": priority, "firstComeFirstServed": fcfs}


class SeededTests(unittest.TestCase):
    def test_strata_and_artifacts_reproduce(self):
        rows = generate()
        self.assertEqual(len(rows), 500)
        self.assertNotEqual(generate(17), rows)
        self.assertEqual(rows, [json.loads(line) for line in (ROOT / ROWS).read_text().splitlines()])
        results = report(rows)
        self.assertEqual(results, json.loads((ROOT / REPORT).read_text()))
        self.assertEqual(sorted(results["arrivalCounts"].values()), [83, 83, 83, 83, 84, 84])
        cells = Counter()
        for row in rows:
            supply = sum(h["stock"] for h in row["hubs"])
            demand = sum(s["demand"] for s in row["shelters"])
            n = sum(v["available"] and v["capacity"] >= 10 for v in row["volunteers"])
            cells[supply * 100 // demand, row["disruption"]["type"], max(1, min(n, 4))] += 1
        self.assertEqual(len(cells), 100)
        self.assertEqual(set(cells.values()), {5})
        for mode in ("baseline", "scripted"):
            for comparison in ("vsFcfs", "vsLegacyCap"):
                for counts in results[mode][comparison].values():
                    self.assertEqual(sum(counts.values()), 500)
            self.assertGreater(results[mode]["vsLegacyCap"]["estimatedMinutes"]["wins"], 0)
            self.assertEqual(results[mode]["vsLegacyCap"]["estimatedMinutes"]["losses"], 0)
            for field in ("urgentBlanketsAllocated", "totalBlanketsAllocated"):
                self.assertEqual(results[mode]["vsLegacyCap"][field]["ties"], len(rows))
            self.assertGreater(results[mode]["vsFcfs"]["estimatedMinutes"]["losses"], 0)

    def verify(self, row, plans, order=(0, 1, 2)):
        for policy, expected in oracle(row, order).items():
            plan = plans[policy]
            trips = [(o["hub"], o["shelter"], o["minutes"]) for o in plan["offers"]]
            self.assertEqual(trips, expected, row["name"])
            remaining = [h["stock"] for h in row["hubs"]]
            unmet = [s["demand"] for s in row["shelters"]]
            for h, s, _ in trips:
                remaining[h] -= 10
                unmet[s] -= 10
            self.assertGreaterEqual(min(remaining + unmet), 0)
            volume = plan["totalBlanketsAllocated"]
            self.assertEqual(volume + sum(remaining), sum(h["stock"] for h in row["hubs"]))
            self.assertEqual(volume + sum(unmet), sum(s["demand"] for s in row["shelters"]))
            urgent = sum(row["shelters"][s]["priority"] in ("CRITICAL", "HIGH") for _, s, _ in trips)
            self.assertEqual(plan["urgentBlanketsAllocated"], 10 * urgent)
            self.assertEqual(plan["estimatedMinutes"], sum(t for _, _, t in trips))

    def test_seeded_original_and_scripted(self):
        for row in generate():
            for snapshot in (row, disrupted(row, row["disruption"])):
                self.verify(snapshot, evaluate(snapshot))

    def test_pilot_variants_and_order_trials(self):
        pilot = json.loads((ROOT / "frontend/src/scenario-lab/dataset.json").read_text(encoding="utf-8"))
        for case in pilot["cases"]:
            row = case["scenario"]
            for variant in case["variants"].values():
                self.verify(disrupted(row, variant["event"]), variant["policies"])
            for order in permutations(range(3)):
                self.verify(row, evaluate(row, order), order)
