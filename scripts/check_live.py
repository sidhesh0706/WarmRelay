"""Verify the actual authenticated HTTP API and the DynamoDB dispatch race."""

import argparse
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

import boto3
from botocore import UNSIGNED
from botocore.config import Config


def request(api_url, method, path, token=None, body=None, key=None, origin=None):
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if origin:
        headers["Origin"] = origin
    if body is not None:
        headers["Content-Type"] = "application/json"
        headers["Idempotency-Key"] = key or str(uuid4())
    payload = json.dumps(body).encode() if body is not None else None
    try:
        with urlopen(Request(api_url + path, data=payload, headers=headers, method=method), timeout=25) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        return error.code, json.load(error)


def expect(result, status, code=None):
    observed, payload = result
    if observed != status or (code and payload.get("error", {}).get("code") != code):
        observed_code = payload.get("error", {}).get("code", "none")
        raise AssertionError(f"Expected {status} {code or ''}; received {observed} {observed_code}")
    return payload


def run_check(config, region):
    api = config["apiUrl"]
    # InitiateAuth uses the same public-client authentication flow as the browser.
    cognito = boto3.client("cognito-idp", region_name=region, config=Config(signature_version=UNSIGNED))
    tokens = {
        username: cognito.initiate_auth(ClientId=config["clientId"], AuthFlow="USER_PASSWORD_AUTH",
                                        AuthParameters={"USERNAME": username, "PASSWORD": password})["AuthenticationResult"]["AccessToken"]
        for username, password in config["users"].items()
    }

    def get_state(username):
        time.sleep(0.25)
        return expect(request(api, "GET", "/v1/state", tokens[username], origin="http://localhost:5173"), 200)

    def write(username, path, body, status=200, code=None, key=None):
        time.sleep(0.25)
        return expect(request(api, "POST", path, tokens[username], body, key), status, code)

    expect(request(api, "GET", "/v1/state"), 401)
    print("Unauthenticated state request rejected (HTTP 401).")
    preflight = Request(api + "/v1/runs", method="OPTIONS", headers={
        "Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type,idempotency-key",
    })
    with urlopen(preflight, timeout=15) as response:
        assert response.status in (200, 204)
        assert response.headers.get("Access-Control-Allow-Origin") == "http://localhost:5173"
        allowed = response.headers.get("Access-Control-Allow-Headers", "").lower()
        assert all(header in allowed for header in ("authorization", "content-type", "idempotency-key"))
    print("Browser CORS preflight accepted for the three required headers.")
    board = get_state("coord-01")
    assert board["viewer"]["role"] == "COORDINATOR" and board["runs"] == [], "Start with a fresh scenario."
    assert board["recommendation"]["shelterId"] == "shelter-01"
    assert board["comparison"]["priorityFirst"]["urgentBlanketsAllocated"] == 10
    assert board["comparison"]["firstComeFirstServed"]["urgentBlanketsAllocated"] == 0
    assert get_state("vol-01")["hubs"] == []
    print("Role-specific state and genuine baseline checked (urgent 10 vs 0 blankets).")

    offer = {"hubId": "hub-01", "shelterId": "shelter-01"}
    write("vol-01", "/v1/runs", offer, 403, "FORBIDDEN")
    original = write("coord-01", "/v1/runs", offer, 201)["run"]
    path = f"/v1/runs/{original['id']}/actions"
    claim = {"action": "CLAIM", "expectedVersion": 1}
    keys = {"vol-01": str(uuid4()), "vol-02": str(uuid4())}
    barrier = threading.Barrier(2)

    def race(username):
        barrier.wait(timeout=5)
        return username, request(api, "POST", path, tokens[username], claim, keys[username])

    time.sleep(0.3)
    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = dict(pool.map(race, keys))
    assert sorted(status for status, _ in outcomes.values()) == [200, 409], "The race did not produce one winner and one conflict."
    winner = next(username for username, result in outcomes.items() if result[0] == 200)
    loser = next(username for username, result in outcomes.items() if result[0] == 409)
    won = expect(outcomes[winner], 200)["run"]
    expect(outcomes[loser], 409, "ALREADY_CLAIMED")
    assert won["assigneeUserId"] == winner and won["version"] == 2
    board = get_state("coord-01")
    assert (board["hubs"][0]["available"], board["hubs"][0]["reserved"]) == (0, 10)
    assert (board["shelters"][0]["unallocated"], board["shelters"][0]["incoming"]) == (0, 10)
    print("Real concurrent claims: HTTP 200 and 409 ALREADY_CLAIMED; one owner and one ten-blanket reservation.")

    replay = write(winner, path, claim, key=keys[winner])
    assert replay["run"] == won
    write(winner, path, {"action": "CANCEL", "expectedVersion": 2}, 409, "IDEMPOTENCY_KEY_REUSED", keys[winner])
    write(loser, path, {"action": "CANCEL", "expectedVersion": 2}, 403, "FORBIDDEN")
    write(winner, path, {"action": "CANCEL", "expectedVersion": 1}, 409, "STALE_VERSION")
    print("Replay is idempotent; changed-payload reuse, non-owner and stale-version writes are rejected.")

    cancelled = write(winner, path, {"action": "CANCEL", "expectedVersion": 2})["run"]
    assert cancelled["status"] == "CANCELLED"
    board = get_state("coord-01")
    assert (board["hubs"][0]["available"], board["hubs"][0]["reserved"]) == (10, 0)
    assert (board["shelters"][0]["unallocated"], board["shelters"][0]["incoming"]) == (10, 0)
    assert board["recommendation"]["shelterId"] == "shelter-01"
    print("Cancellation restored ten available and ten unallocated blankets; replacement recommended.")

    replacement = write("coord-01", "/v1/runs", offer, 201)["run"]
    path = f"/v1/runs/{replacement['id']}/actions"
    write(loser, path, {"action": "CLAIM", "expectedVersion": 1})
    write(loser, path, {"action": "PICK_UP", "expectedVersion": 2})
    delivered = write(loser, path, {"action": "DELIVER", "expectedVersion": 3})["run"]
    assert delivered["status"] == "DELIVERED" and delivered["version"] == 4
    board = get_state("coord-01")
    assert (board["shelters"][0]["incoming"], board["shelters"][0]["delivered"]) == (0, 10)
    assert sum(hub["available"] + hub["reserved"] for hub in board["hubs"]) + sum(shelter["delivered"] for shelter in board["shelters"]) == 16
    assert board["recommendation"] is None
    print("Replacement delivered; incoming 0, delivered 10, original 16 blankets conserved.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--credentials-file", required=True, type=Path)
    parser.add_argument("--region", default="ap-south-1")
    args = parser.parse_args()
    run_check(json.loads(args.credentials_file.read_text(encoding="utf-8")), args.region)


if __name__ == "__main__":
    main()
