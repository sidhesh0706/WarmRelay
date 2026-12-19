import copy
import json
import unittest
from pathlib import Path

from scripts.scenario_lab import build, compile_case, evaluate, validate


def example():
    return {
        "name": "Test scenario",
        "hubs": [{"stock": 10}, {"stock": 6}],
        "shelters": [
            {"demand": 10, "priority": "STANDARD", "deadline": 40},
            {"demand": 10, "priority": "HIGH", "deadline": 30},
            {"demand": 10, "priority": "CRITICAL", "deadline": 25},
        ],
        "routes": [[7, 13, 18], [15, 8, 11]],
        "volunteers": [{"available": True, "capacity": 10}],
        "disruption": {"type": "closure", "hub": 0, "shelter": 2, "value": 0},
    }


class ScenarioLabTests(unittest.TestCase):
    def test_one_driver_can_use_hub_previously_saved_for_high(self):
        sample = example()
        sample["hubs"][1]["stock"] = 10
        sample["shelters"][1]["deadline"] = 8
        # Only hub 1 can reach HIGH on time. With two drivers, save it for HIGH.
        single = evaluate(sample)["priorityFirst"]
        self.assertEqual(evaluate(sample, legacy_cap=True)["priorityFirst"]["estimatedMinutes"], 18)
        self.assertEqual(single["uncappedTrips"], 2)
        self.assertEqual(single["offers"], [{"hub": 1, "shelter": 2, "minutes": 11}])
        sample["volunteers"].append({"available": True, "capacity": 10})
        self.assertEqual(evaluate(sample)["priorityFirst"]["offers"], [
            {"hub": 0, "shelter": 2, "minutes": 18},
            {"hub": 1, "shelter": 1, "minutes": 8},
        ])

    def test_earlier_deadline_then_travel_then_stable_pair(self):
        sample = example()
        sample["hubs"][1]["stock"] = 10
        for shelter in sample["shelters"]:
            shelter["priority"] = "HIGH"
        sample["routes"] = [[7, 7, 25], [7, 7, 26]]
        self.assertEqual(evaluate(sample)["priorityFirst"]["estimatedMinutes"], 25)
        sample["shelters"][2]["deadline"] = 24
        self.assertEqual(evaluate(sample)["priorityFirst"]["offers"], [
            {"hub": 0, "shelter": 1, "minutes": 7}])
        sample["shelters"][0]["deadline"] = 30
        self.assertEqual(evaluate(sample)["priorityFirst"]["offers"], [
            {"hub": 0, "shelter": 0, "minutes": 7}])

    def test_published_artifact_reproduces(self):
        root = Path(__file__).resolve().parents[1]
        artifact = json.loads((root / "frontend/src/scenario-lab/dataset.json").read_text(encoding="utf-8"))
        folder = root / "data/scenario-lab"
        source = folder / "pilot.jsonl"
        provenance = folder / "provenance.json"
        rows = [json.loads(line) for line in source.read_text(encoding="utf-8-sig").splitlines() if line.strip()]
        self.assertEqual(artifact, build(rows, json.loads(provenance.read_text(encoding="utf-8-sig"))))

    def test_policy_and_disruption_results(self):
        scenario = example()
        case = compile_case(validate(scenario))
        original = case["variants"]["baseline"]["policies"]
        self.assertEqual(original["priorityFirst"]["urgentBlanketsAllocated"], 10)
        self.assertEqual(original["priorityFirst"]["estimatedMinutes"], 18)
        self.assertEqual(original["firstComeFirstServed"]["urgentBlanketsAllocated"], 0)
        self.assertEqual(original["firstComeFirstServed"]["estimatedMinutes"], 7)
        closure = case["variants"]["scripted"]["policies"]
        self.assertEqual(closure["priorityFirst"]["estimatedMinutes"], 13)
        for plan in case["variants"]["cancellation-0"]["policies"].values():
            self.assertEqual(plan["totalBlanketsAllocated"], 0)
            self.assertEqual(plan["uncappedTrips"], 1)
        self.assertEqual(scenario, example())

    def test_schema_dedup_and_reproducibility(self):
        sample = example()
        duplicate = {**sample, "name": "Renamed"}
        bad = copy.deepcopy(sample)
        bad["routes"][0][0] = True
        invalid = copy.deepcopy(sample)
        invalid["hubs"].append({"stock": 10})
        rows = [sample, duplicate, bad, invalid]
        first = build(rows, {"provider": "Test"})
        self.assertEqual(first, build(rows, {"provider": "Test"}))
        self.assertEqual(first["validation"]["received"], 4)
        self.assertEqual(first["validation"]["accepted"], 1)
        self.assertEqual(len(first["validation"]["rejected"]), 3)
        self.assertEqual(first["requestOrderSensitivity"]["trials"], 6)
        self.assertEqual(sum(first["requestOrderSensitivity"]["outcomes"].values()), 6)

    def test_available_volunteer_cap_and_invariants(self):
        sample = example()
        sample["hubs"] = [{"stock": 40}, {"stock": 40}]
        sample["volunteers"].append({"available": True, "capacity": 9})
        sample["volunteers"].append({"available": False, "capacity": 20})
        for plan in evaluate(sample).values():
            self.assertEqual(len(plan["offers"]), 1)
            self.assertEqual(plan["uncappedTrips"], 3)
        for variant in compile_case(sample)["variants"].values():
            for plan in variant["policies"].values():
                self.assertEqual(plan["totalBlanketsAllocated"], 10 * len(plan["offers"]))
                self.assertLessEqual(plan["urgentBlanketsAllocated"], plan["totalBlanketsAllocated"])
                self.assertEqual(plan["estimatedMinutes"], sum(o["minutes"] for o in plan["offers"]))


if __name__ == "__main__":
    unittest.main()
