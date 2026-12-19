"""Authenticated production acceptance during exclusive demo maintenance only."""
import argparse
import json
import subprocess
from pathlib import Path
from uuid import uuid4

import boto3

from backend.warmrelay.domain import initial_state
from backend.warmrelay.persistence import STATE_KEY, serialize
from scripts.check_intelligence_live import LiveChecks, expect, request, stack_outputs

COORD, VOL = "coord-01", "vol-01"
PATH = "/v1/shelters/shelter-01/demand"
PAIR = {"hubId": "hub-01", "shelterId": "shelter-01"}
CLAIM = {"action": "CLAIM", "expectedVersion": 1}


def edit(count, version, priority="CRITICAL"):
    return {"outstanding": count, "priority": priority, "expectedVersion": version}


class DemandChecks(LiveChecks):
    def replace(self, before, after):
        self.repository.client.put_item(
            TableName=self.repository.table_name, Item=serialize(after),
            ConditionExpression="#revision = :revision AND #generation = :generation",
            ExpressionAttributeNames={"#revision": "revision", "#generation": "generation"},
            ExpressionAttributeValues=serialize({":revision": before["revision"], ":generation": before["generation"]}),
        )

    def isolated(self, case):
        original = self.repository.state_item()
        assert original["state"] == initial_state() and original["revision"] == 0, "Demo in use"
        board = self.state()
        self.generation = uuid4().hex
        self.receipts = {}
        self.initial_stock = 16
        self.shelter_demand = {s["id"]: s["unallocated"] for s in original["state"]["shelters"]}
        fixture = dict(pk=STATE_KEY, generation=self.generation, revision=0, state=initial_state())
        self.replace(original, fixture)
        try:
            case()
            self.checkpoint()
        finally:
            current = self.repository.state_item()
            if current["generation"] != self.generation or current["revision"] != len(self.receipts):
                raise RuntimeError("Unexpected write. Stop and reconcile before restoring the demo.")
            self.replace(current, original)
            assert self.repository.state_item() == original and self.state() == board
            print("Exact snapshot and authenticated board restored", flush=True)

    def record(self, actor, path, body, key, result):
        super().record(actor, path, body, key, result)
        status, payload = result
        label = body.get("action", "EDIT" if path.endswith("/demand") else "PUBLISH")
        print(label, status, payload.get("error", {}).get("code", ""), flush=True)

    def checkpoint(self):
        board = self.audit()
        stock = [sum(h[k] for h in board["hubs"]) for k in ("available", "reserved")]
        stock += [sum(r["quantity"] for r in board["runs"] if r["status"] == "IN_TRANSIT"),
                  sum(s["delivered"] for s in board["shelters"])]
        print("Receipts", len(self.receipts), "stock", stock,
              "next", (board["recommendation"] or {}).get("shelterId"), flush=True)
        return board

    def publish(self):
        run = self.write(COORD, "/v1/runs", PAIR, 201)["run"]
        return f"/v1/runs/{run['id']}/actions"

    def workflow(self):
        assert self.checkpoint()["recommendation"]["shelterId"] == "shelter-01"
        expect(request(self.api, "POST", PATH, body=edit(0, 0)), 401)
        print("Unauthenticated edit 401")
        self.write(VOL, PATH, edit(0, 0), 403, "FORBIDDEN")
        self.write(COORD, PATH, edit(-1, 0), 400, "INVALID_REQUEST")
        old = self.publish()
        key = str(uuid4())
        body = edit(10, 0, "STANDARD")
        first = self.write(COORD, PATH, body, key=key)
        assert first["withdrawnOfferIds"] == [old.split("/")[3]]
        assert first["recommendation"]["shelterId"] == "shelter-03"
        assert self.checkpoint()["recommendation"] == first["recommendation"]
        assert not self.state(VOL)["runs"]
        self.write(VOL, old, CLAIM, 409, "RECOMMENDATION_STALE")
        self.write(COORD, PATH, edit(10, 0), 409, "IDEMPOTENCY_KEY_REUSED", key)
        self.write(COORD, PATH, edit(10, 0), 409, "DEMAND_STALE")
        self.write(COORD, PATH, edit(10, 1))
        path = self.publish()
        assert old != path
        assert self.write(COORD, PATH, body, key=key) == first
        self.write(COORD, PATH, edit(15, 2))
        self.write(VOL, path, CLAIM, 409, "STALE_VERSION")
        self.write(VOL, path, dict(CLAIM, expectedVersion=2))
        self.write(COORD, PATH, edit(9, 3), 409, "DEMAND_COMMITTED")
        self.write(COORD, PATH, edit(17, 3))
        assert self.checkpoint()["shelters"][0]["incoming"] == 10
        self.write(VOL, path, {"action": "CANCEL", "expectedVersion": 3})
        assert self.checkpoint()["shelters"][0]["unallocated"] == 17
        replacement = self.publish()
        assert replacement not in (old, path)
        self.write("vol-02", replacement, CLAIM)
        self.write("vol-02", replacement, {"action": "PICK_UP", "expectedVersion": 2})
        self.write(COORD, PATH, edit(0, 4), 409, "DEMAND_COMMITTED")
        self.write(COORD, PATH, edit(18, 4))
        assert self.checkpoint()["shelters"][0]["incoming"] == 10
        self.write("vol-02", replacement, {"action": "DELIVER", "expectedVersion": 3})
        self.write(COORD, PATH, edit(18, 5), 409, "DEMAND_STALE")
        assert self.checkpoint()["shelters"][0]["unallocated"] == 8
        self.write(COORD, PATH, edit(0, 6))
        assert self.state()["shelters"][0]["delivered"] == 10

    def contention(self, reverse=False):
        path = self.publish()
        calls = [(COORD, PATH, edit(0, 0), str(uuid4())), (VOL, path, CLAIM, str(uuid4()))]
        if reverse:
            claim, update = self.race(calls[::-1])
        else:
            update, claim = self.race(calls)
        if update[0] == 200:
            expect(claim, 409, "RECOMMENDATION_STALE")
            assert self.state()["recommendation"]["shelterId"] == "shelter-03"
        else:
            expect(claim, 200)
            expect(update, 409, "DEMAND_COMMITTED")
            assert self.state()["hubs"][0]["reserved"] == 10
        assert len(self.receipts) == 2

    def browser(self, config):
        child = subprocess.run(["node", "verify-demand.mjs"], cwd=Path(__file__).resolve().parents[1] / "frontend",
                               input=json.dumps(config), text=True, stdout=subprocess.PIPE, timeout=100)
        for line in child.stdout.splitlines():
            entry = json.loads(line)
            self.record(COORD, PATH, entry["body"], entry["key"], (entry["status"], entry["response"]))
        child.check_returncode()
        assert len(self.receipts) == 1 and self.state()["recommendation"]["shelterId"] == "shelter-03"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--credentials-file", type=Path, required=True)
    parser.add_argument("--exclusive-maintenance", action="store_true", required=True)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--browser", action="store_true")
    modes.add_argument("--reverse-race", action="store_true", help="Reverse client submission order, still barrier synchronized")
    args = parser.parse_args()
    if not __debug__:
        raise RuntimeError("Assertions required")
    session = boto3.Session(profile_name="warmrelay", region_name="ap-south-1")
    output = stack_outputs(session, "warmrelay-dev")
    config = json.loads(args.credentials_file.read_text(encoding="utf-8"))
    assert (config["apiUrl"], config["userPoolId"], config["clientId"]) == (
        output["ApiUrl"], output["UserPoolId"], output["UserPoolClientId"])
    checks = DemandChecks(config, session, output["TableName"])
    if args.browser:
        checks.isolated(lambda: checks.browser(config))
    elif args.reverse_race:
        checks.isolated(lambda: checks.contention(reverse=True))
    else:
        checks.isolated(checks.workflow)
        checks.isolated(checks.contention)


if __name__ == "__main__":
    main()
