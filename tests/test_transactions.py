"""Race real API and Repository code against an atomic two-Put DynamoDB double."""

import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from threading import Barrier, Event, Lock
from unittest.mock import patch

from botocore.exceptions import ClientError, ReadTimeoutError

from backend.warmrelay.api import handle
from backend.warmrelay.domain import initial_state
from backend.warmrelay.persistence import Repository, STATE_KEY, deserialize, serialize
from test_api import event


def cancelled(reason):
    return ClientError({"Error": {"Code": "TransactionCanceledException"},
                        "CancellationReasons": [{"Code": reason}, {"Code": "None"}]}, "TransactWriteItems")


class AtomicTable:
    def __init__(self):
        self.items = {STATE_KEY: serialize({"pk": STATE_KEY, "generation": "g1",
                                            "revision": 0, "state": initial_state()})}
        self.lock = Lock()
        self.gate = None
        self.conflicts = 0
        self.writes = 0
        self.fault = None

    def get_item(self, *, TableName, Key, ConsistentRead):
        assert ConsistentRead and TableName == "demo"
        with self.lock:
            item = self.items.get(deserialize(Key)["pk"])
            return {"Item": deepcopy(item)} if item else {}

    def transact_write_items(self, *, TransactItems, **kwargs):
        state, receipt = [entry["Put"] for entry in TransactItems]
        assert state["TableName"] == receipt["TableName"] == "demo"
        assert state["ConditionExpression"] == "#revision = :revision AND #generation = :generation"
        assert state["ExpressionAttributeNames"] == {"#revision": "revision", "#generation": "generation"}
        assert receipt["ConditionExpression"] == "attribute_not_exists(pk)"
        expected = deserialize(state["ExpressionAttributeValues"])
        key = deserialize(receipt["Item"])["pk"]
        # Both HTTP requests must reach the write before either can commit.
        gate = self.gate
        if gate:
            gate.wait(timeout=5)
        with self.lock:
            self.gate = None
            self.writes += 1
            current = deserialize(self.items[STATE_KEY])
            if self.fault == "reset":
                self.items[STATE_KEY] = serialize({**current, "generation": "g2"})
                self.fault = None
                raise cancelled("ConditionalCheckFailed")
            if self.fault in ("ValidationError", "TransactionConflict"):
                raise cancelled(self.fault)
            if (key in self.items or current["generation"] != expected[":generation"]
                    or current["revision"] != expected[":revision"]):
                self.conflicts += 1
                raise cancelled("ConditionalCheckFailed")
            self.items.update({STATE_KEY: deepcopy(state["Item"]), key: deepcopy(receipt["Item"])})
            if self.fault == "lost reply":
                self.fault = None
                raise ReadTimeoutError(endpoint_url="https://example.invalid")


def publication():
    return event("POST", "/v1/runs", "coord", "COORDINATOR",
                 {"hubId": "hub-01", "shelterId": "shelter-01"})


def action(run, name="CLAIM", version=1, actor="a"):
    return event("POST", f"/v1/runs/{run}/actions", actor, "VOLUNTEER",
                 {"action": name, "expectedVersion": version})


def demand(count=0, priority="HIGH", version=0, sid="shelter-01"):
    return event("POST", f"/v1/shelters/{sid}/demand", "coord", "COORDINATOR",
                 {"outstanding": count, "priority": priority, "expectedVersion": version})


class TransactionTests(unittest.TestCase):
    def setUp(self):
        self.db = AtomicTable()
        self.repo = Repository(self.db, "demo")
        sleeper = patch("backend.warmrelay.persistence.time.sleep")
        sleeper.start()
        self.addCleanup(sleeper.stop)

    def send(self, request):
        response = handle(request, self.repo)
        return response["statusCode"], json.loads(response["body"])

    def race(self, left, right):
        before = self.db.conflicts
        self.db.gate = Barrier(2)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = sorted(pool.map(self.send, (left, right)), key=lambda r: r[0])
        self.assertEqual(self.db.conflicts - before, 1)
        return results

    def committed(self, count):
        self.assertEqual(self.repo.state_item()["revision"], count)
        self.assertEqual(sorted(deserialize(v)["revision"] for k, v in self.db.items.items()
                                if k != STATE_KEY), list(range(1, count + 1)))

    def test_demand_input_and_access(self):
        for groups, status in [("VOLUNTEER", 403), ([], 403), (None, 401)]:
            request = demand()
            claims = request["requestContext"]["authorizer"]["jwt"]["claims"]
            claims["cognito:groups"] = groups
            if groups is None:
                claims["token_use"] = "id"
            self.assertEqual(self.send(request)[0], status)
        for request in (demand(-1), demand(True), demand(10001), demand(2.5),
                        demand(priority="urgent"), demand(priority=[]),
                        demand(version=True), demand(version=-1),
                        {**demand(), "body": "{}"}, {**demand(), "headers": {}},
                        {**demand(), "body": json.dumps({**json.loads(demand()["body"]), "incoming": 10})}):
            self.assertEqual(self.send(request)[0], 400)
        self.assertEqual(self.send(demand(sid="unknown"))[0], 404)
        self.assertEqual(self.repo.read(), initial_state())
        self.committed(0)

    def test_priority_alone_can_displace_another_shelters_offer(self):
        self.send(demand(10, "STANDARD"))
        offer = publication()
        offer["body"] = json.dumps({"hubId": "hub-01", "shelterId": "shelter-03"})
        east = self.send(offer)[1]["run"]["id"]
        result = self.send(demand(10, "CRITICAL", 1))[1]
        self.assertEqual(result["withdrawnOfferIds"], [east])
        self.assertEqual(result["recommendation"]["shelterId"], "shelter-01")
        self.assertEqual(self.send(action(east))[1]["error"]["code"], "RECOMMENDATION_STALE")
        self.assertEqual(self.repo.read()["hubs"], initial_state()["hubs"])
        self.committed(3)

    def test_withdraw_replan_and_republish(self):
        old = self.send(publication())[1]["run"]["id"]
        edit = demand()
        status, result = self.send(edit)
        self.assertEqual(status, 200)
        self.assertEqual(result["withdrawnOfferIds"], [old])
        self.assertEqual(result["recommendation"]["shelterId"], "shelter-03")
        self.assertEqual(self.send(action(old))[1]["error"]["code"], "RECOMMENDATION_STALE")
        self.assertEqual(self.send(demand(10, "CRITICAL", 1))[0], 200)
        new = self.send(publication())[1]["run"]["id"]
        self.assertNotEqual(old, new)
        self.assertEqual(self.send(edit), (status, result))
        self.assertEqual(self.send(action(new))[0], 200)
        self.assertEqual(self.repo.read()["hubs"][0]["reserved"], 10)
        self.committed(5)

    def test_kept_offer_requires_fresh_claim_and_cancellation_restores_new_total(self):
        run = self.send(publication())[1]["run"]["id"]
        result = self.send(demand(25, "CRITICAL"))[1]
        self.assertEqual(result["withdrawnOfferIds"], [])
        self.assertEqual(self.send(action(run))[1]["error"]["code"], "STALE_VERSION")
        self.assertEqual(self.send(action(run, version=2))[0], 200)
        self.assertEqual(self.send(demand(17, "STANDARD", 1))[0], 200)
        self.assertEqual(self.send(action(run, "CANCEL", 3))[0], 200)
        state = self.repo.read()
        self.assertEqual(state["hubs"], initial_state()["hubs"])
        self.assertEqual(state["shelters"][0]["unallocated"], 17)
        self.assertEqual(state["shelters"][0]["incoming"], 0)
        self.committed(5)

    def test_protect_claimed_in_transit_and_delivered(self):
        run = self.send(publication())[1]["run"]["id"]
        self.send(action(run))
        for transition in ("PICK_UP", "DELIVER"):
            before = self.repo.read()
            version = before["shelters"][0].get("demandVersion", 0)
            self.assertEqual(self.send(demand(9, version=int(version)))[1]["error"]["code"], "DEMAND_COMMITTED")
            self.assertEqual(before, self.repo.read())
            self.assertEqual(self.send(demand(15, version=int(version)))[0], 200)
            current = self.repo.read()
            self.assertEqual(current["runs"], before["runs"])
            self.assertEqual(current["hubs"], before["hubs"])
            self.assertEqual(current["shelters"][0]["unallocated"], 5)
            self.assertEqual(self.send(action(run, transition, int(current["runs"][0]["version"])))[0], 200)
        self.assertEqual(self.send(demand(15, version=2))[1]["error"]["code"], "DEMAND_STALE")
        self.assertEqual(self.send(demand(0, version=3))[0], 200)
        state = self.repo.read()
        self.assertEqual(state["shelters"][0]["delivered"], 10)
        self.assertEqual(state["shelters"][0]["incoming"], 0)
        self.assertEqual(sum(h["available"] + h["reserved"] for h in state["hubs"]), 6)
        self.committed(7)

    def test_update_racing_claim_commits_one_consistent_outcome(self):
        run = self.send(publication())[1]["run"]["id"]
        ok, conflict = self.race(demand(), action(run))
        self.assertEqual((ok[0], conflict[0]), (200, 409))
        state = self.repo.read()
        claimed = "run" in ok[1]
        self.assertEqual(conflict[1]["error"]["code"], "DEMAND_COMMITTED" if claimed else "RECOMMENDATION_STALE")
        self.assertEqual(state["hubs"][0]["reserved"], 10 if claimed else 0)
        self.assertEqual(state["shelters"][0]["incoming"], state["hubs"][0]["reserved"])
        self.assertEqual(state["shelters"][0]["unallocated"], 0)
        self.assertEqual(len(state["runs"]), int(claimed))
        self.assertEqual(sum(h["available"] + h["reserved"] for h in state["hubs"]), 16)
        self.committed(2)

    def test_force_both_commit_orders_against_same_snapshot(self):
        # Pause one request after it has validated the old snapshot. The loser
        # must retry against the winner's counters, even for a compatible edit.
        for claim_first in (True, False):
            for count in (0, 17):
                with self.subTest(claim_first=claim_first, count=count):
                    self.db = AtomicTable()
                    self.repo = Repository(self.db, "demo")
                    run = self.send(publication())[1]["run"]["id"]
                    claim, edit = action(run), demand(count, "CRITICAL")
                    winner, loser = (claim, edit) if claim_first else (edit, claim)
                    ready, release = Event(), Event()
                    commit = self.db.transact_write_items

                    def pause_first(**kwargs):
                        if not ready.is_set():
                            ready.set()
                            self.assertTrue(release.wait(5))
                        return commit(**kwargs)

                    with patch.object(self.db, "transact_write_items", pause_first), ThreadPoolExecutor(1) as pool:
                        delayed = pool.submit(self.send, loser)
                        try:
                            self.assertTrue(ready.wait(5))
                            first = self.send(winner)
                            self.assertEqual(first[0], 200)
                        finally:
                            release.set()
                        second = delayed.result()
                    self.assertEqual(self.db.conflicts, 1)
                    if claim_first and count:
                        self.assertEqual(second[0], 200)
                    else:
                        code = "DEMAND_COMMITTED" if claim_first else (
                            "STALE_VERSION" if count else "RECOMMENDATION_STALE")
                        self.assertEqual((second[0], second[1]["error"]["code"]), (409, code))
                    self.assertEqual(self.send(winner), first)
                    state = self.repo.read()
                    hub, shelter = state["hubs"][0], state["shelters"][0]
                    self.assertEqual(hub["reserved"], 10 if claim_first else 0)
                    self.assertEqual(hub["available"] + hub["reserved"], 10)
                    self.assertEqual(shelter["incoming"], hub["reserved"])
                    self.assertEqual(shelter["unallocated"], max(0, count - hub["reserved"]))
                    self.committed(3 if claim_first and count else 2)

    def test_concurrent_edits_and_duplicate_replays(self):
        edit = demand(20)
        left, right = self.race(edit, edit)
        self.assertEqual(left, right)
        self.assertEqual(left[0], 200)
        for other in (demand(21), demand(20, sid="shelter-02")):
            other["headers"] = edit["headers"]
            self.assertEqual(self.send(other)[1]["error"]["code"], "IDEMPOTENCY_KEY_REUSED")
        winner, conflict = self.race(demand(3, version=1), demand(11, version=1))
        self.assertEqual(winner[0], 200)
        self.assertEqual(conflict[1]["error"]["code"], "DEMAND_STALE")
        self.assertEqual(self.send(edit), left)
        self.assertEqual(self.repo.read()["shelters"][0], winner[1]["shelter"])
        self.committed(2)

    def test_publish_different_keys_creates_one_offer(self):
        success, conflict = self.race(publication(), publication())
        self.assertEqual(success[0], 201)
        self.assertEqual((conflict[0], conflict[1]["error"]["code"]), (409, "RECOMMENDATION_STALE"))
        self.assertEqual(self.repo.read()["runs"], [success[1]["run"]])
        self.committed(1)

    def test_identical_keys_replay_even_after_state_changes(self):
        request = publication()
        left, right = self.race(request, request)
        self.assertEqual(left, right)
        self.assertEqual(left[0], 201)
        self.send(action(left[1]["run"]["id"]))
        self.assertEqual(self.send(request), left)
        request["body"] = json.dumps({"hubId": "hub-02", "shelterId": "shelter-03"})
        self.assertEqual(self.send(request)[1]["error"]["code"], "IDEMPOTENCY_KEY_REUSED")
        self.committed(2)

    def test_actor_scoped_key_single_claim_then_cancel_replay_and_replacement(self):
        run = self.send(publication())[1]["run"]["id"]
        a, b = action(run), action(run, actor="b")
        b["headers"] = a["headers"]
        success, conflict = self.race(a, b)
        self.assertEqual(success[0], 200)
        self.assertEqual((conflict[0], conflict[1]["error"]["code"]), (409, "ALREADY_CLAIMED"))
        owner = success[1]["run"]["assigneeUserId"]
        self.assertEqual(self.repo.read()["hubs"][0]["reserved"], 10)
        cancel = action(run, "CANCEL", 2, owner)
        result = self.send(cancel)
        replacement = self.send(publication())[1]["run"]["id"]
        self.send(action(replacement, actor="b" if owner == "a" else "a"))
        self.assertEqual(self.send(cancel), result)
        state = self.repo.read()
        self.assertEqual([r["status"] for r in state["runs"]], ["CANCELLED", "CLAIMED"])
        self.assertEqual((state["hubs"][0]["available"], state["shelters"][0]["incoming"]), (0, 10))
        self.committed(5)

    def test_cancel_racing_pickup_cannot_both_release_and_transport(self):
        run = self.send(publication())[1]["run"]["id"]
        self.send(action(run))
        success, conflict = self.race(action(run, "CANCEL", 2), action(run, "PICK_UP", 2))
        self.assertEqual(success[0], 200)
        self.assertEqual((conflict[0], conflict[1]["error"]["code"]), (409, "STALE_VERSION"))
        state = self.repo.read()
        hub, shelter = state["hubs"][0], state["shelters"][0]
        self.assertEqual(hub["reserved"], 0)
        expected = {"CANCELLED": (10, 10, 0), "IN_TRANSIT": (0, 0, 10)}
        self.assertEqual((hub["available"], shelter["unallocated"], shelter["incoming"]),
                         expected[state["runs"][0]["status"]])
        self.committed(3)

    def test_generation_reset_during_retry_aborts(self):
        self.db.fault = "reset"
        self.assertEqual(self.send(publication())[1]["error"]["code"], "STALE_VERSION")
        self.committed(0)

    def test_same_key_racing_different_actions_replays_only_the_winner(self):
        run = self.send(publication())[1]["run"]["id"]
        self.send(action(run))
        cancel, pickup = action(run, "CANCEL", 2), action(run, "PICK_UP", 2)
        pickup["headers"] = cancel["headers"]
        success, conflict = self.race(cancel, pickup)
        self.assertEqual(success[0], 200)
        self.assertEqual((conflict[0], conflict[1]["error"]["code"]), (409, "IDEMPOTENCY_KEY_REUSED"))
        winner, loser = (cancel, pickup) if success[1]["run"]["status"] == "CANCELLED" else (pickup, cancel)
        self.assertEqual(self.send(winner), success)
        self.assertEqual(self.send(loser), conflict)
        self.assertEqual(self.repo.read()["runs"], [success[1]["run"]])
        self.committed(3)

    def test_lost_commit_reply_recovered_by_same_key(self):
        self.db.fault = "lost reply"
        request = publication()
        self.assertEqual(self.send(request)[0], 503)
        self.assertEqual(self.send(request), (201, {"run": self.repo.read()["runs"][0]}))
        self.committed(1)

    def test_validation_failure_is_not_retried_as_contention(self):
        self.db.fault = "ValidationError"
        with self.assertRaises(ClientError):
            self.repo.mutate("a", "key", "publish", {}, lambda state: (201, {}))
        self.assertEqual(self.db.writes, 1)
        self.committed(0)

    def test_exhausted_conflicts_leave_no_partial_state(self):
        self.db.fault = "TransactionConflict"
        self.assertEqual(self.send(publication())[0], 503)
        self.assertEqual(self.db.writes, 7)
        self.assertEqual(self.repo.read(), initial_state())
        self.committed(0)

    def test_independent_claims_both_commit_after_replanning(self):
        item = self.repo.state_item()
        item["state"]["hubs"][1]["available"] = 10
        self.db.items[STATE_KEY] = serialize(item)
        runs = []
        for _ in range(2):
            state = self.send(event("GET", "/v1/state", "coord", "COORDINATOR"))[1]
            pair = {k: state["recommendation"][k] for k in ("hubId", "shelterId")}
            request = event("POST", "/v1/runs", "coord", "COORDINATOR", pair)
            runs.append(self.send(request)[1]["run"]["id"])
        results = self.race(action(runs[0]), action(runs[1], actor="b"))
        self.assertEqual([result[0] for result in results], [200, 200])
        state = self.repo.read()
        self.assertEqual([h["reserved"] for h in state["hubs"]], [10, 10])
        self.assertEqual([s["incoming"] for s in state["shelters"]], [10, 0, 10])
        self.committed(4)
