"""Race real API and Repository code against an atomic two-Put DynamoDB double."""

import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from threading import Barrier, Lock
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
        self.db.gate = Barrier(2)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = sorted(pool.map(self.send, (left, right)), key=lambda r: r[0])
        self.assertEqual(self.db.conflicts, 1)
        return results

    def committed(self, count):
        self.assertEqual(self.repo.state_item()["revision"], count)
        self.assertEqual(sorted(deserialize(v)["revision"] for k, v in self.db.items.items()
                                if k != STATE_KEY), list(range(1, count + 1)))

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
