import unittest
from datetime import datetime, timezone

from backend.warmrelay.domain import ApiError, apply_action, comparison, initial_state, publish, recommend


class AllocationTests(unittest.TestCase):
    def test_urgent_shelter_beats_earlier_request_and_nearer_route(self):
        state = initial_state()
        self.assertEqual(recommend(state)["shelterId"], "shelter-01")
        self.assertEqual(comparison(), {
            "priorityFirst": {"urgentBlanketsAllocated": 10, "totalBlanketsAllocated": 10, "estimatedMinutes": 18},
            "firstComeFirstServed": {"urgentBlanketsAllocated": 0, "totalBlanketsAllocated": 10, "estimatedMinutes": 7},
        })

    def test_insufficient_stock_or_deadline_prevents_recommendation(self):
        state = initial_state()
        state["hubs"][0]["available"] = 9
        self.assertIsNone(recommend(state))
        state = initial_state()
        self.assertIsNone(recommend(state, now=datetime(2026, 12, 20, tzinfo=timezone.utc)))

    def test_closed_critical_shelter_falls_back_to_high(self):
        state = initial_state()
        state["shelters"][0]["intakeCutoffAt"] = "2026-12-17T02:31:00Z"
        self.assertEqual(recommend(state)["shelterId"], "shelter-03")


class DispatchTests(unittest.TestCase):
    def setUp(self):
        self.state = initial_state()
        self.run = publish(self.state, "hub-01", "shelter-01", "run-01")

    def test_claim_reserves_stock_and_demand_and_rejects_competitor(self):
        run = apply_action(self.state, "run-01", "CLAIM", 1, "vol-01")
        self.assertEqual((run["status"], run["assigneeUserId"], run["version"]), ("CLAIMED", "vol-01", 2))
        self.assertEqual((self.state["hubs"][0]["available"], self.state["hubs"][0]["reserved"]), (0, 10))
        self.assertEqual((self.state["shelters"][0]["unallocated"], self.state["shelters"][0]["incoming"]), (0, 10))
        with self.assertRaises(ApiError) as error:
            apply_action(self.state, "run-01", "CLAIM", 1, "vol-02")
        self.assertEqual((error.exception.status, error.exception.code), (409, "ALREADY_CLAIMED"))

    def test_cancellation_restores_reservations_for_replacement(self):
        apply_action(self.state, "run-01", "CLAIM", 1, "vol-01")
        run = apply_action(self.state, "run-01", "CANCEL", 2, "vol-01")
        self.assertEqual((run["status"], run["assigneeUserId"]), ("CANCELLED", "vol-01"))
        self.assertEqual((self.state["hubs"][0]["available"], self.state["hubs"][0]["reserved"]), (10, 0))
        self.assertEqual((self.state["shelters"][0]["unallocated"], self.state["shelters"][0]["incoming"]), (10, 0))
        self.assertEqual(recommend(self.state)["shelterId"], "shelter-01")
        publish(self.state, "hub-01", "shelter-01", "run-02")
        apply_action(self.state, "run-02", "CLAIM", 1, "vol-02")
        apply_action(self.state, "run-02", "PICK_UP", 2, "vol-02")
        apply_action(self.state, "run-02", "DELIVER", 3, "vol-02")
        self.assertEqual((self.state["shelters"][0]["incoming"], self.state["shelters"][0]["delivered"]), (0, 10))
        self.assertEqual((self.state["hubs"][0]["available"], self.state["hubs"][0]["reserved"]), (0, 0))
        self.assertIsNone(recommend(self.state))

    def test_other_volunteer_cannot_cancel_and_stale_version_rejected(self):
        apply_action(self.state, "run-01", "CLAIM", 1, "vol-01")
        for expected_version, actor, expected_status, expected_code in [
            (2, "vol-02", 403, "FORBIDDEN"), (1, "vol-01", 409, "STALE_VERSION")
        ]:
            with self.subTest(actor=actor, version=expected_version):
                with self.assertRaises(ApiError) as error:
                    apply_action(self.state, "run-01", "CANCEL", expected_version, actor)
                self.assertEqual((error.exception.status, error.exception.code), (expected_status, expected_code))

    def test_duplicate_publication_rejected_before_claim(self):
        self.assertIsNone(recommend(self.state))
        with self.assertRaises(ApiError) as error:
            publish(self.state, "hub-01", "shelter-01", "run-02")
        self.assertEqual(error.exception.code, "RECOMMENDATION_STALE")
        self.assertEqual(len(self.state["runs"]), 1)
        self.assertEqual((self.state["hubs"][0]["available"], self.state["hubs"][0]["reserved"]), (10, 0))

    def test_claim_rejects_insufficient_demand_even_with_available_stock(self):
        self.state["shelters"][0]["unallocated"] = 9
        with self.assertRaises(ApiError) as error:
            apply_action(self.state, "run-01", "CLAIM", 1, "vol-01")
        self.assertEqual(error.exception.code, "INSUFFICIENT_STOCK_OR_DEMAND")
        self.assertEqual((self.state["hubs"][0]["available"], self.state["hubs"][0]["reserved"]), (10, 0))

    def test_cancel_releases_stock_even_if_no_destination_is_feasible_now(self):
        apply_action(self.state, "run-01", "CLAIM", 1, "vol-01")
        for shelter in self.state["shelters"]:
            shelter["intakeCutoffAt"] = "2026-12-17T02:31:00Z"
        apply_action(self.state, "run-01", "CANCEL", 2, "vol-01")
        self.assertEqual((self.state["hubs"][0]["available"], self.state["hubs"][0]["reserved"]), (10, 0))
        self.assertEqual((self.state["shelters"][0]["unallocated"], self.state["shelters"][0]["incoming"]), (10, 0))
        self.assertIsNone(recommend(self.state))

    def test_cancel_after_pickup_is_rejected_without_recreating_hub_stock(self):
        apply_action(self.state, "run-01", "CLAIM", 1, "vol-01")
        apply_action(self.state, "run-01", "PICK_UP", 2, "vol-01")
        with self.assertRaises(ApiError) as error:
            apply_action(self.state, "run-01", "CANCEL", 3, "vol-01")
        self.assertEqual(error.exception.code, "INVALID_TRANSITION")
        self.assertEqual((self.state["hubs"][0]["available"], self.state["hubs"][0]["reserved"]), (0, 0))


if __name__ == "__main__":
    unittest.main()
