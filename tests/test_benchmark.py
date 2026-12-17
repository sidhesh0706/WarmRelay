import json
import unittest
from collections import Counter
from copy import deepcopy
from itertools import product
from pathlib import Path

from backend.warmrelay.domain import TRAVEL_MINUTES, allocation_plan, board, initial_state, publish
from scripts.benchmark import benchmark, scenario, scenarios


class BenchmarkTests(unittest.TestCase):
    def test_v1_fixture_matches_documented_json(self):
        contract = Path(__file__).resolve().parents[1] / "docs" / "api-contract.md"
        fixture = json.loads(contract.read_text(encoding="utf-8").split("```json")[1].split("```")[0])
        self.assertEqual(board(initial_state(), "coord-01", "COORDINATOR"), fixture)

    def test_expected_totals_and_travel_cost(self):
        result = benchmark()
        self.assertEqual(result, benchmark())
        self.assertEqual(result["totals"], {
            "priorityFirst": {"urgentBlanketsAllocated": 130, "totalBlanketsAllocated": 170, "estimatedMinutes": 220},
            "firstComeFirstServed": {"urgentBlanketsAllocated": 70, "totalBlanketsAllocated": 170, "estimatedMinutes": 144},
        })

    def test_plans_respect_capacity_and_match_successive_publications(self):
        for name, state in scenarios().items():
            with self.subTest(name=name):
                before = deepcopy(state)
                for fcfs in (True, False):
                    plan = allocation_plan(state, first_come=fcfs)
                    self.assertEqual(state, before)
                    for records, key, quantity in (("hubs", "hubId", "available"),
                                                   ("shelters", "shelterId", "unallocated")):
                        counts = Counter(r[key] for r in plan)
                        for row in state[records]:
                            self.assertLessEqual(counts[row["id"]] * 10, row[quantity])
                for i, choice in enumerate(allocation_plan(state)):
                    publish(state, choice["hubId"], choice["shelterId"], str(i))
                self.assertEqual(allocation_plan(state), [])
                self.assertEqual(state["hubs"], before["hubs"])
                self.assertEqual(state["shelters"], before["shelters"])

    def test_all_road_subsets_against_independent_exhaustive_assignment(self):
        # One bundle per shelter. Try every possible hub or no delivery.
        destinations = ["shelter-01", "shelter-03", "shelter-02"]
        edges = [(hub, sid) for hub in TRAVEL_MINUTES for sid in destinations]
        for mask in range(64):
            routes = {hub: {} for hub in TRAVEL_MINUTES}
            for index, (hub, sid) in enumerate(edges):
                if mask & (1 << index):
                    routes[hub][sid] = TRAVEL_MINUTES[hub][sid]
            options = [[None] + [h for h in routes if sid in routes[h]] for sid in destinations]
            for stock in ((10, 10), (20, 10), (10, 20), (20, 20)):
                feasible = []
                for assignment in product(*options):
                    if any(assignment.count(h) * 10 > cap for h, cap in zip(routes, stock)):
                        continue
                    travel = sum(routes[h][s] for h, s in zip(assignment, destinations) if h)
                    feasible.append((tuple(bool(h) for h in assignment), -travel))
                plan = allocation_plan(scenario(stock=stock, routes=routes))
                served = {r["shelterId"] for r in plan}
                score = tuple(s in served for s in destinations), -sum(r["estimatedMinutes"] for r in plan)
                self.assertEqual(score, max(feasible), (mask, stock))
