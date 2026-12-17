import unittest
from copy import deepcopy
from datetime import datetime, timedelta
from decimal import Decimal

from backend.warmrelay.domain import ApiError, initial_state, recommend, publish, apply_action, board


class PlanningTests(unittest.TestCase):
    def setUp(self):
        self.state = initial_state()
        self.a, self.b = self.state["hubs"]
        self.north, self.market, self.east = self.state["shelters"]

    def test_preserve_the_only_route_to_east(self):
        self.b["available"] = 10
        self.east["intakeCutoffAt"] = "2026-12-17T02:39:00Z"
        self.assertEqual(recommend(self.state)["hubId"], "hub-01")
        publish(self.state, "hub-01", "shelter-01", "north")
        second = recommend(self.state)
        self.assertEqual((second["hubId"], second["shelterId"]), ("hub-02", "shelter-03"))
        publish(self.state, "hub-02", "shelter-03", "east")
        self.assertIsNone(recommend(self.state))
        for run in ("east", "north"):
            apply_action(self.state, run, "CLAIM", 1, run)
        self.assertEqual((self.a["reserved"], self.b["reserved"]), (10, 10))

    def test_multiple_bundles_one_open_per_pair(self):
        self.a["available"] = self.north["unallocated"] = 20
        publish(self.state, "hub-01", "shelter-01", "one")
        self.assertEqual(recommend(self.state)["shelterId"], "shelter-03")
        with self.assertRaises(ApiError) as error:
            publish(self.state, "hub-01", "shelter-01", "two")
        self.assertEqual(error.exception.code, "RECOMMENDATION_STALE")
        apply_action(self.state, "one", "CLAIM", 1, "v")
        self.assertEqual(recommend(self.state)["shelterId"], "shelter-01")

    def test_exact_deadline_and_one_second_late(self):
        now = datetime.fromisoformat(self.north["intakeCutoffAt"]) - timedelta(minutes=18)
        self.assertEqual(recommend(self.state, now=now)["shelterId"], "shelter-01")
        self.assertEqual(recommend(self.state, now=now + timedelta(seconds=1))["shelterId"], "shelter-03")

    def test_route_changes_and_deadline_expiry_reject_claim_without_mutation(self):
        publish(self.state, "hub-01", "shelter-01", "one")
        for changes in ({"travelMinutes": {}}, {"travelMinutes": {"hub-01": {"shelter-01": 19}}},
                        {"scenarioTime": "2026-12-20T00:00:00Z"}):
            state = deepcopy(self.state)
            state.update(changes)
            before = deepcopy(state)
            with self.assertRaises(ApiError) as error:
                apply_action(state, "one", "CLAIM", 1, "v")
            self.assertEqual(error.exception.code, "RECOMMENDATION_STALE")
            self.assertEqual(state, before)
            self.assertEqual(board(state, "v", "VOLUNTEER")["runs"], [])

    def test_deadline_then_travel_then_stable_ids(self):
        self.east["priority"] = "CRITICAL"
        self.assertEqual(recommend(self.state)["shelterId"], "shelter-01")
        self.east["intakeCutoffAt"] = self.north["intakeCutoffAt"]
        self.assertEqual(recommend(self.state)["shelterId"], "shelter-03")
        self.state["travelMinutes"] = {"hub-01": {"shelter-01": Decimal(13), "shelter-03": 13}}
        self.state["shelters"].reverse()
        self.assertEqual(recommend(self.state)["shelterId"], "shelter-01")

    def test_invalid_routes_and_fragmented_inventory(self):
        for minutes in (None, -1, 0, True, 1.5):
            self.state["travelMinutes"] = {"hub-01": {"shelter-01": minutes}}
            self.assertIsNone(recommend(self.state))
        del self.state["travelMinutes"]
        self.a["available"] = self.b["available"] = 9
        self.assertIsNone(recommend(self.state))

    def test_cancellation_replans_after_road_closure_and_conserves_stock(self):
        publish(self.state, "hub-01", "shelter-01", "first")
        apply_action(self.state, "first", "CLAIM", 1, "a")
        self.state["travelMinutes"] = {"hub-01": {"shelter-03": 12}}
        apply_action(self.state, "first", "CANCEL", 2, "a")
        self.assertEqual(recommend(self.state)["shelterId"], "shelter-03")
        publish(self.state, "hub-01", "shelter-03", "replacement")
        for version, action in enumerate(("CLAIM", "PICK_UP", "DELIVER"), 1):
            apply_action(self.state, "replacement", action, version, "b")
            physical = sum(h["available"] + h["reserved"] for h in self.state["hubs"])
            transit = sum(r["quantity"] for r in self.state["runs"] if r["status"] == "IN_TRANSIT")
            delivered = sum(s["delivered"] for s in self.state["shelters"])
            self.assertEqual(physical + transit + delivered, 16)
            for s in self.state["shelters"]:
                self.assertEqual(s["unallocated"] + s["incoming"] + s["delivered"], 10)
        self.assertEqual((self.north["unallocated"], self.east["delivered"]), (10, 10))

    def test_legacy_duplicate_cannot_jump_ahead_of_original(self):
        first = publish(self.state, "hub-01", "shelter-01", "first")
        self.state["runs"].append({**first, "id": "duplicate"})
        self.assertEqual(board(self.state, "v", "VOLUNTEER")["runs"], [first])
        with self.assertRaises(ApiError) as error:
            apply_action(self.state, "duplicate", "CLAIM", 1, "v")
        self.assertEqual(error.exception.code, "RECOMMENDATION_STALE")
        apply_action(self.state, "first", "CLAIM", 1, "v")
        self.assertEqual(self.a["reserved"], 10)
