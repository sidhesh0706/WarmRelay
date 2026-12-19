"""Live AWS acceptance checks. Run only during coordinated demo maintenance."""

import argparse
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import Request, urlopen
from uuid import uuid4

import boto3
from botocore import UNSIGNED
from botocore.config import Config

from backend.warmrelay.domain import initial_state, publish, TRAVEL_MINUTES
from backend.warmrelay.persistence import Repository, STATE_KEY, serialize, deserialize, fingerprint
from scripts.benchmark import scenario
from scripts.check_live import request, expect
from scripts.setup_demo import stack_outputs


class LiveChecks:
    def __init__(self, config, session, table):
        self.api = config["apiUrl"]
        self.repository = Repository(session.client("dynamodb"), table)
        cognito = session.client("cognito-idp", config=Config(signature_version=UNSIGNED))
        self.tokens = {}
        self.id_tokens = {}
        for username, password in config["users"].items():
            auth = cognito.initiate_auth(ClientId=config["clientId"], AuthFlow="USER_PASSWORD_AUTH",
                                         AuthParameters={"USERNAME": username, "PASSWORD": password})["AuthenticationResult"]
            self.tokens[username] = auth["AccessToken"]
            self.id_tokens[username] = auth["IdToken"]

    def reset(self, state):
        previous = self.repository.state_item()
        self.generation = uuid4().hex
        self.repository.client.put_item(
            TableName=self.repository.table_name,
            Item=serialize({"pk": STATE_KEY, "revision": 0, "generation": self.generation, "state": state}),
            ConditionExpression="#revision = :revision AND #generation = :generation",
            ExpressionAttributeNames={"#revision": "revision", "#generation": "generation"},
            ExpressionAttributeValues=serialize({":revision": previous["revision"], ":generation": previous["generation"]}),
        )
        self.receipts = {}
        self.initial_stock = sum(h["available"] for h in state["hubs"])
        self.shelter_demand = {s["id"]: s["unallocated"] for s in state["shelters"]}

    def state(self, actor="coord-01"):
        time.sleep(0.24)
        return expect(request(self.api, "GET", "/v1/state", self.tokens[actor]), 200)

    def send(self, actor, path, body, key):
        return request(self.api, "POST", path, self.tokens[actor], body, key)

    def record(self, actor, path, body, key, result):
        status, payload = result
        if status not in (200, 201):
            return
        if path.endswith("/demand"):
            operation = "update-demand:" + path.split("/")[3]
        else:
            operation = "publish" if path == "/v1/runs" else f"{body['action']}:{path.split('/')[3]}"
        receipt_key = "OP#" + fingerprint([self.generation, actor, key])
        receipt = (actor, operation, fingerprint({"operation": operation, "body": body}), status, payload)
        if receipt_key in self.receipts:
            assert self.receipts[receipt_key] == receipt
        if receipt_key not in self.receipts and path.endswith("/demand"):
            shelter = payload["shelter"]
            assert shelter["id"] == path.split("/")[3]
            assert shelter["priority"] == body["priority"]
            assert shelter["demandVersion"] == body["expectedVersion"] + 1
            assert shelter["unallocated"] + shelter["incoming"] == body["outstanding"]
            self.shelter_demand[shelter["id"]] = body["outstanding"] + shelter["delivered"]
        self.receipts[receipt_key] = receipt

    def write(self, actor, path, body, status=200, code=None, key=None):
        key = key or str(uuid4())
        time.sleep(0.24)
        result = self.send(actor, path, body, key)
        payload = expect(result, status, code)
        self.record(actor, path, body, key, result)
        return payload

    def race(self, calls):
        barrier = threading.Barrier(len(calls))
        def submit(call):
            barrier.wait(timeout=5)
            return self.send(*call)
        time.sleep(0.3)
        with ThreadPoolExecutor(max_workers=len(calls)) as pool:
            results = list(pool.map(submit, calls))
        for call, result in zip(calls, results):
            self.record(*call, result)
        return results

    def audit(self):
        snapshot = self.repository.state_item()
        assert snapshot["generation"] == self.generation
        assert snapshot["revision"] == len(self.receipts)
        entries = []
        args = {
            "TableName": self.repository.table_name, "ConsistentRead": True,
            "FilterExpression": "#generation = :generation AND begins_with(pk, :prefix)",
            "ExpressionAttributeNames": {"#generation": "generation"},
            "ExpressionAttributeValues": serialize({":generation": self.generation, ":prefix": "OP#"}),
        }
        while True:
            page = self.repository.client.scan(**args)
            entries.extend(deserialize(item) for item in page["Items"])
            if "LastEvaluatedKey" not in page:
                break
            args["ExclusiveStartKey"] = page["LastEvaluatedKey"]
        assert {entry["pk"] for entry in entries} == set(self.receipts)
        assert sorted(int(entry["revision"]) for entry in entries) == list(range(1, len(entries) + 1))
        for entry in entries:
            assert (entry["actor"], entry["operation"], entry["requestHash"], entry["status"], entry["response"]) == self.receipts[entry["pk"]]
        state = self.state()
        for field in ("hubs", "shelters", "runs"):
            assert state[field] == snapshot["state"][field]
        assert sum(h["available"] + h["reserved"] for h in state["hubs"]) + sum(
            run["quantity"] for run in state["runs"] if run["status"] == "IN_TRANSIT") + sum(
            shelter["delivered"] for shelter in state["shelters"]) == self.initial_stock
        for h in state["hubs"]:
            assert h["reserved"] == sum(r["quantity"] for r in state["runs"]
                                        if r["hub"]["id"] == h["id"] and r["status"] == "CLAIMED")
            assert min(h["available"], h["reserved"]) >= 0
        for s in state["shelters"]:
            assert s["unallocated"] + s["incoming"] + s["delivered"] == self.shelter_demand[s["id"]]
            assert s["incoming"] == sum(r["quantity"] for r in state["runs"]
                                        if r["shelter"]["id"] == s["id"] and r["status"] in ("CLAIMED", "IN_TRANSIT"))
            assert s["delivered"] == sum(r["quantity"] for r in state["runs"]
                                         if r["shelter"]["id"] == s["id"] and r["status"] == "DELIVERED")
            assert min(s["unallocated"], s["incoming"], s["delivered"]) >= 0
        return state

    def authentication(self):
        expect(request(self.api, "GET", "/v1/state"), 401)
        expect(request(self.api, "GET", "/v1/state", "invalid-token"), 401)
        expect(request(self.api, "GET", "/v1/state", self.id_tokens["coord-01"]), 401)
        preflight = Request(self.api + "/v1/runs", method="OPTIONS", headers={
            "Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type,idempotency-key",
        })
        with urlopen(preflight, timeout=15) as response:
            assert response.status in (200, 204)
            assert response.headers.get("Access-Control-Allow-Origin") == "http://localhost:5173"
            allowed = response.headers.get("Access-Control-Allow-Headers", "").lower()
            assert all(header in allowed for header in ("authorization", "content-type", "idempotency-key"))
        coord = self.state()
        assert coord["viewer"] == {"userId": "coord-01", "role": "COORDINATOR"}
        for user in ("vol-01", "vol-02"):
            vol = self.state(user)
            assert vol["viewer"] == {"userId": user, "role": "VOLUNTEER"}
            assert (vol["hubs"], vol["shelters"], vol["recommendation"], vol["comparison"]) == ([], [], None, None)
        self.write("vol-01", "/v1/runs", {"hubId": "hub-01", "shelterId": "shelter-01"}, 403, "FORBIDDEN")
        self.write("coord-01", "/v1/runs/missing/actions", {"action": "CLAIM", "expectedVersion": 1}, 403, "FORBIDDEN")
        print("Cognito: all 3 accounts signed in; missing, invalid and ID tokens rejected; cross-role writes rejected; browser CORS verified.")

    def baseline(self):
        self.reset(initial_state())
        fixture = json.loads((Path(__file__).resolve().parents[1] / "docs/api-contract.md").read_text(encoding="utf-8").split("```json")[1].split("```")[0])
        assert self.state() == fixture
        self.authentication()
        offer = {"hubId": "hub-01", "shelterId": "shelter-01"}
        self.write("coord-01", "/v1/runs", {**offer, "shelterId": "shelter-02"}, 409, "RECOMMENDATION_STALE")
        calls = [("coord-01", "/v1/runs", offer, str(uuid4())) for _ in range(2)]
        results = self.race(calls)
        assert sorted(r[0] for r in results) == [201, 409]
        winner_index = next(i for i, r in enumerate(results) if r[0] == 201)
        original = expect(results[winner_index], 201)
        expect(results[1 - winner_index], 409, "RECOMMENDATION_STALE")
        assert self.write(*calls[winner_index][:3], status=201, key=calls[winner_index][3]) == original
        self.write("coord-01", "/v1/runs", offer, 409, "RECOMMENDATION_STALE")
        state = self.audit()
        assert state["runs"] == [original["run"]] and state["recommendation"] is None
        assert state["hubs"][0]["available"] == 10 and state["hubs"][0]["reserved"] == 0
        assert self.state("vol-01")["runs"] == state["runs"]
        print("Concurrent distinct-key publications: 201 + 409; replay exact; one OPEN, revision 1, no physical reservation.")

        path = f"/v1/runs/{original['run']['id']}/actions"
        claim = {"action": "CLAIM", "expectedVersion": 1}
        # Same UUID across different actors must never replay another volunteer's response.
        key = str(uuid4())
        calls = [(user, path, claim, key) for user in ("vol-01", "vol-02")]
        results = self.race(calls)
        assert sorted(r[0] for r in results) == [200, 409]
        winner_index = next(i for i, r in enumerate(results) if r[0] == 200)
        winner, loser = calls[winner_index][0], calls[1 - winner_index][0]
        claimed = expect(results[winner_index], 200)
        expect(results[1 - winner_index], 409, "ALREADY_CLAIMED")
        assert claimed["run"]["assigneeUserId"] == winner
        state = self.audit()
        assert state["hubs"][0]["reserved"] == 10 and state["shelters"][0]["incoming"] == 10
        assert self.state(loser)["runs"] == []
        assert self.write(winner, path, claim, key=key) == claimed
        cancel = {"action": "CANCEL", "expectedVersion": 2}
        self.write(winner, path, cancel, 409, "IDEMPOTENCY_KEY_REUSED", key)
        self.write(loser, path, cancel, 403, "FORBIDDEN")
        self.write(winner, path, {**cancel, "expectedVersion": 1}, 409, "STALE_VERSION")
        print("Concurrent volunteer claims: 200 + 409 ALREADY_CLAIMED; actor-scoped UUID, single reservation and owner checked.")

        cancel_key = str(uuid4())
        cancelled = self.write(winner, path, cancel, key=cancel_key)
        state = self.audit()
        assert state["runs"][0]["status"] == "CANCELLED"
        assert state["hubs"][0]["available"] == 10 and state["shelters"][0]["unallocated"] == 10
        assert state["recommendation"]["shelterId"] == "shelter-01"
        call = ("coord-01", "/v1/runs", offer, str(uuid4()))
        results = self.race([call, call])
        assert results[0] == results[1] and results[0][0] == 201
        replacement = results[0][1]["run"]
        assert replacement["id"] != original["run"]["id"]
        replacement_path = f"/v1/runs/{replacement['id']}/actions"
        self.write(loser, replacement_path, claim)
        assert self.write(winner, path, cancel, key=cancel_key) == cancelled
        self.write(loser, replacement_path, {"action": "PICK_UP", "expectedVersion": 2})
        state = self.audit()
        assert state["runs"][-1]["status"] == "IN_TRANSIT"
        self.write(loser, replacement_path, {"action": "CANCEL", "expectedVersion": 3}, 409, "INVALID_TRANSITION")
        delivery = self.write(loser, replacement_path, {"action": "DELIVER", "expectedVersion": 3})
        state = self.audit()
        assert delivery["run"]["status"] == "DELIVERED" and delivery["run"]["version"] == 4
        assert state["shelters"][0]["delivered"] == 10 and state["recommendation"] is None
        assert len(self.receipts) == 7
        print("Same-key concurrent publication: 201 + identical 201; cancellation/replacement/pickup/delivery verified.")
        print("Baseline DynamoDB: revisions 1–7, exactly 7 matching receipts, 16 blankets conserved including in-transit.")

    def constrained_routes(self):
        self.reset(scenario(stock=(10, 10), cutoffs={2: 39}))
        state = self.state()
        assert (state["recommendation"]["hubId"], state["recommendation"]["shelterId"], state["recommendation"]["estimatedMinutes"]) == ("hub-01", "shelter-01", 18)
        first = self.write("coord-01", "/v1/runs", {"hubId": "hub-01", "shelterId": "shelter-01"}, 201)["run"]
        state = self.state()
        assert (state["recommendation"]["hubId"], state["recommendation"]["shelterId"], state["recommendation"]["estimatedMinutes"]) == ("hub-02", "shelter-03", 8)
        second = self.write("coord-01", "/v1/runs", {"hubId": "hub-02", "shelterId": "shelter-03"}, 201)["run"]
        assert self.state()["recommendation"] is None
        paths = [f"/v1/runs/{run['id']}/actions" for run in (first, second)]
        claim = {"action": "CLAIM", "expectedVersion": 1}
        calls = [(user, path, claim, str(uuid4())) for user, path in zip(("vol-01", "vol-02"), paths)]
        results = self.race(calls)
        assert [result[0] for result in results] == [200, 200]
        state = self.audit()
        assert [h["reserved"] for h in state["hubs"]] == [10, 10]
        assert [s["incoming"] for s in state["shelters"]] == [10, 0, 10]
        print("Constrained route fixture: North via hub-01 (18 min), East via hub-02 (8 min); both claims 200.")
        calls = [("vol-01", paths[0], {"action": action, "expectedVersion": 2}, str(uuid4()))
                 for action in ("CANCEL", "PICK_UP")]
        results = self.race(calls)
        assert sorted(r[0] for r in results) == [200, 409]
        expect(next(r for r in results if r[0] == 409), 409, "STALE_VERSION")
        state = self.audit()
        assert len(self.receipts) == 5
        assert state["runs"][0]["status"] in ("CANCELLED", "IN_TRANSIT")
        print(f"Cancellation/pickup race: 200 + 409 STALE_VERSION; {state['runs'][0]['status']} won. Revisions 1–5, 5 receipts, 20 conserved.")


    def stale_offer(self):
        state = initial_state()
        # Install a controlled legacy OPEN offer with an obsolete ETA, then use
        # only the public API to test rejection and inspect the stored snapshot.
        run = publish(state, "hub-01", "shelter-01", "stale-fixture-run")
        state["travelMinutes"] = {hub: dict(routes) for hub, routes in TRAVEL_MINUTES.items()}
        state["travelMinutes"]["hub-01"]["shelter-01"] = 19
        self.reset(state)
        assert self.state("vol-01")["runs"] == []
        assert self.state()["recommendation"]["shelterId"] == "shelter-03"
        self.write("vol-01", f"/v1/runs/{run['id']}/actions",
                   {"action": "CLAIM", "expectedVersion": 1}, 409, "RECOMMENDATION_STALE")
        self.audit()
        assert self.repository.read() == state and not self.receipts
        print("Stale ETA fixture: hidden from volunteers, claim 409 RECOMMENDATION_STALE; state unchanged, revision 0, no receipts.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--credentials-file", required=True, type=Path)
    parser.add_argument("--profile", default="warmrelay")
    parser.add_argument("--region", default="ap-south-1")
    parser.add_argument("--stack", default="warmrelay-dev")
    args = parser.parse_args()
    session = boto3.Session(profile_name=args.profile, region_name=args.region)
    output = stack_outputs(session, args.stack)
    config = json.loads(args.credentials_file.read_text(encoding="utf-8"))
    assert (config["apiUrl"], config["userPoolId"], config["clientId"]) == (output["ApiUrl"], output["UserPoolId"], output["UserPoolClientId"])
    checks = LiveChecks(config, session, output["TableName"])
    assert checks.repository.read() == initial_state(), "Start with an initialized, unused demo."
    try:
        checks.baseline()
        checks.constrained_routes()
        checks.stale_offer()
    finally:
        checks.repository.seed(reset=True)
        snapshot = checks.repository.state_item()
        assert snapshot["revision"] == 0 and snapshot["state"] == initial_state()
        assert checks.state()["runs"] == [] and checks.state()["recommendation"]["shelterId"] == "shelter-01"
        print("Clean demo restored and authenticated GET verified; prior receipt generations retained.")


if __name__ == "__main__":
    main()
