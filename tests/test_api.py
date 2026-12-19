import json
import unittest
from uuid import uuid4

from backend.warmrelay.api import handle
from backend.warmrelay.domain import initial_state


class InMemoryRepository:
    def __init__(self):
        self.state = initial_state()

    def read(self):
        return self.state

    def mutate(self, actor, key, operation, body, transition):
        return transition(self.state)


def event(method, path, username, groups, body=None):
    return {
        "rawPath": path,
        "headers": {"content-type": "application/json", "idempotency-key": str(uuid4())},
        "requestContext": {"http": {"method": method}, "authorizer": {"jwt": {"claims": {
            "username": username, "sub": username, "cognito:groups": groups, "token_use": "access",
        }}}},
        "body": json.dumps(body) if body is not None else None,
    }


class HttpContractTests(unittest.TestCase):
    def setUp(self):
        self.repo = InMemoryRepository()

    def call(self, method, path, username, groups, body=None):
        result = handle(event(method, path, username, groups, body), self.repo)
        return result["statusCode"], json.loads(result["body"])

    def test_coordinator_and_volunteer_get_role_specific_contract(self):
        code, body = self.call("GET", "/v1/state", "coord-01", "[COORDINATOR]")
        self.assertEqual(code, 200)
        self.assertEqual(set(body), {"viewer", "hubs", "shelters", "recommendation", "comparison", "runs"})
        self.assertEqual(body["recommendation"]["shelterId"], "shelter-01")
        code, body = self.call("GET", "/v1/state", "vol-01", '["VOLUNTEER"]')
        self.assertEqual(code, 200)
        self.assertEqual((body["hubs"], body["shelters"], body["recommendation"], body["comparison"]), ([], [], None, None))

    def test_volunteer_cannot_publish_and_coordinator_cannot_claim(self):
        code, _ = self.call("POST", "/v1/runs", "vol-01", "VOLUNTEER", {"hubId": "hub-01", "shelterId": "shelter-01"})
        self.assertEqual(code, 403)
        code, _ = self.call("POST", "/v1/runs/example/actions", "coord-01", "COORDINATOR", {"action": "CLAIM", "expectedVersion": 1})
        self.assertEqual(code, 403)

    def test_claim_conflict_body_and_visibility(self):
        code, body = self.call("POST", "/v1/runs", "coord-01", "COORDINATOR", {"hubId": "hub-01", "shelterId": "shelter-01"})
        self.assertEqual(code, 201)
        run_id = body["run"]["id"]
        code, _ = self.call("POST", f"/v1/runs/{run_id}/actions", "vol-01", "VOLUNTEER", {"action": "CLAIM", "expectedVersion": 1})
        self.assertEqual(code, 200)
        code, problem = self.call("POST", f"/v1/runs/{run_id}/actions", "vol-02", "VOLUNTEER", {"action": "CLAIM", "expectedVersion": 1})
        self.assertEqual((code, problem), (409, {"error": {"code": "ALREADY_CLAIMED", "message": "This run was already claimed."}}))
        code, result = self.call("GET", "/v1/state", "vol-02", "VOLUNTEER")
        self.assertEqual((code, result["runs"]), (200, []))

    def test_invalid_action_or_version_rejected_with_bad_request(self):
        for body in ({"action": "PUBLISH", "expectedVersion": 1}, {"action": "CLAIM", "expectedVersion": True}):
            with self.subTest(body=body):
                code, result = self.call("POST", "/v1/runs/example/actions", "vol-01", "VOLUNTEER", body)
                self.assertEqual((code, result["error"]["code"]), (400, "INVALID_REQUEST"))

    def test_missing_auth_and_id_token_rejected(self):
        request = event("GET", "/v1/state", "coord-01", "COORDINATOR")
        request["requestContext"]["authorizer"]["jwt"]["claims"]["token_use"] = "id"
        self.assertEqual(handle(request, self.repo)["statusCode"], 401)
        del request["requestContext"]["authorizer"]
        self.assertEqual(handle(request, self.repo)["statusCode"], 401)

    def test_ambiguous_or_missing_role_cannot_publish(self):
        for groups in ([], None, ["OTHER"], ["VOLUNTEER", "COORDINATOR"], "[COORDINATOR, VOLUNTEER]"):
            with self.subTest(groups=groups):
                status, body = self.call("POST", "/v1/runs", "coord-01", groups,
                                         {"hubId": "hub-01", "shelterId": "shelter-01"})
                self.assertEqual((status, body["error"]["code"]), (403, "FORBIDDEN"))
        self.assertEqual(self.repo.state, initial_state())

    def test_missing_or_malformed_key_is_rejected_before_publish(self):
        for headers in ({}, {"Idempotency-Key": "invalid"}):
            request = event("POST", "/v1/runs", "coord-01", "COORDINATOR",
                            {"hubId": "hub-01", "shelterId": "shelter-01"})
            request["headers"] = headers
            result = handle(request, self.repo)
            self.assertEqual(result["statusCode"], 400)
            self.assertEqual(json.loads(result["body"])["error"]["code"], "INVALID_REQUEST")
            self.assertEqual(result["headers"]["cache-control"], "no-store")
        self.assertEqual(self.repo.state, initial_state())
