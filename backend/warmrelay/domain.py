"""Allocation and dispatch rules for the bounded winter relief scenario."""

from datetime import datetime, timedelta

BUNDLE_SIZE = 10
PRIORITY = {"CRITICAL": 0, "HIGH": 1, "STANDARD": 2}
TRAVEL_MINUTES = {
    "hub-01": {"shelter-01": 18, "shelter-02": 7, "shelter-03": 13},
    "hub-02": {"shelter-01": 11, "shelter-02": 15, "shelter-03": 8},
}
REQUEST_ORDER = {"shelter-02": 0, "shelter-03": 1, "shelter-01": 2}


class ApiError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def initial_state():
    # A fixed scenario clock makes the synthetic demonstration reproducible after judging opens.
    return {
        "scenarioTime": "2026-12-17T02:30:00Z",
        "hubs": [
            {"id": "hub-01", "name": "Campus Collection Point", "available": 10, "reserved": 0},
            {"id": "hub-02", "name": "Community Collection Point", "available": 6, "reserved": 0},
        ],
        "shelters": [
            {"id": "shelter-01", "name": "North Night Shelter", "priority": "CRITICAL",
             "unallocated": 10, "incoming": 0, "delivered": 0, "intakeCutoffAt": "2026-12-19T14:30:00Z"},
            {"id": "shelter-02", "name": "Market Shelter", "priority": "STANDARD",
             "unallocated": 10, "incoming": 0, "delivered": 0, "intakeCutoffAt": "2026-12-19T15:30:00Z"},
            {"id": "shelter-03", "name": "East Community Shelter", "priority": "HIGH",
             "unallocated": 10, "incoming": 0, "delivered": 0, "intakeCutoffAt": "2026-12-19T15:00:00Z"},
        ],
        "runs": [],
    }


def recommend(state, *, now=None, first_come=False):
    now = now or datetime.fromisoformat(state["scenarioTime"])
    candidates = []
    for hub in state["hubs"]:
        if hub["available"] < BUNDLE_SIZE:
            continue
        for shelter in state["shelters"]:
            minutes = TRAVEL_MINUTES.get(hub["id"], {}).get(shelter["id"])
            if minutes is None or shelter["unallocated"] < BUNDLE_SIZE:
                continue
            cutoff = datetime.fromisoformat(shelter["intakeCutoffAt"])
            if now + timedelta(minutes=minutes) > cutoff:
                continue
            if first_come:
                rank = (REQUEST_ORDER[shelter["id"]], minutes, shelter["id"], hub["id"])
            else:
                rank = (PRIORITY[shelter["priority"]], cutoff, minutes, shelter["id"], hub["id"])
            candidates.append((rank, hub, shelter, minutes))
    if not candidates:
        return None

    _, hub, shelter, minutes = min(candidates, key=lambda candidate: candidate[0])
    if first_come:
        reason = f"{shelter['name']} has the earliest feasible request."
    else:
        reason = f"{shelter['name']} has the highest urgency among feasible destinations."
    return {
        "hubId": hub["id"], "shelterId": shelter["id"], "quantity": BUNDLE_SIZE,
        "estimatedMinutes": minutes, "reason": reason,
    }


def comparison():
    state = initial_state()
    metrics = {}
    for key, first_come in (("priorityFirst", False), ("firstComeFirstServed", True)):
        selection = recommend(state, first_come=first_come)
        if selection is None:
            metrics[key] = {"urgentBlanketsAllocated": 0, "totalBlanketsAllocated": 0, "estimatedMinutes": 0}
            continue
        shelter = next(item for item in state["shelters"] if item["id"] == selection["shelterId"])
        metrics[key] = {
            "urgentBlanketsAllocated": selection["quantity"] if shelter["priority"] in ("CRITICAL", "HIGH") else 0,
            "totalBlanketsAllocated": selection["quantity"],
            "estimatedMinutes": selection["estimatedMinutes"],
        }
    return metrics


def publish(state, hub_id, shelter_id, run_id):
    selection = recommend(state)
    if selection is None or (hub_id, shelter_id) != (selection["hubId"], selection["shelterId"]):
        raise ApiError(409, "RECOMMENDATION_STALE", "The recommendation has changed. Refresh and try again.")
    hub = next(item for item in state["hubs"] if item["id"] == hub_id)
    shelter = next(item for item in state["shelters"] if item["id"] == shelter_id)
    run = {
        "id": run_id, "status": "OPEN", "version": 1,
        "hub": {"id": hub_id, "name": hub["name"]},
        "shelter": {"id": shelter_id, "name": shelter["name"]},
        "quantity": BUNDLE_SIZE, "estimatedMinutes": selection["estimatedMinutes"],
        "assigneeUserId": None,
    }
    state["runs"].append(run)
    return run


def apply_action(state, run_id, action, expected_version, actor):
    run = next((item for item in state["runs"] if item["id"] == run_id), None)
    if run is None:
        raise ApiError(404, "RUN_NOT_FOUND", "This run no longer exists.")
    if action == "CLAIM" and run["status"] in ("CLAIMED", "IN_TRANSIT", "DELIVERED") and run["assigneeUserId"] != actor:
        raise ApiError(409, "ALREADY_CLAIMED", "This run was already claimed.")
    if action != "CLAIM" and run["assigneeUserId"] != actor:
        raise ApiError(403, "FORBIDDEN", "Only the assigned volunteer can update this run.")
    if run["version"] != expected_version:
        raise ApiError(409, "STALE_VERSION", "The run has changed. Refresh and try again.")

    transitions = {
        "CLAIM": ("OPEN", "CLAIMED"), "CANCEL": ("CLAIMED", "CANCELLED"),
        "PICK_UP": ("CLAIMED", "IN_TRANSIT"), "DELIVER": ("IN_TRANSIT", "DELIVERED"),
    }
    if action not in transitions:
        raise ApiError(400, "INVALID_REQUEST", "Unknown action.")
    required, target = transitions[action]
    if run["status"] != required:
        raise ApiError(409, "INVALID_TRANSITION", "This action is unavailable for the current run status.")

    hub = next(item for item in state["hubs"] if item["id"] == run["hub"]["id"])
    shelter = next(item for item in state["shelters"] if item["id"] == run["shelter"]["id"])
    quantity = run["quantity"]

    if action == "CLAIM":
        if hub["available"] < quantity or shelter["unallocated"] < quantity:
            raise ApiError(409, "INSUFFICIENT_STOCK_OR_DEMAND", "The blanket stock or shelter demand is no longer available.")
        hub["available"] -= quantity
        hub["reserved"] += quantity
        shelter["unallocated"] -= quantity
        shelter["incoming"] += quantity
        run["assigneeUserId"] = actor
    elif action == "CANCEL":
        if hub["reserved"] < quantity or shelter["incoming"] < quantity:
            raise ApiError(409, "INSUFFICIENT_STOCK_OR_DEMAND", "The reservation is no longer available.")
        hub["reserved"] -= quantity
        hub["available"] += quantity
        shelter["incoming"] -= quantity
        shelter["unallocated"] += quantity
    elif action == "PICK_UP":
        if hub["reserved"] < quantity:
            raise ApiError(409, "INSUFFICIENT_STOCK_OR_DEMAND", "The reservation is no longer available.")
        hub["reserved"] -= quantity
    else:
        if shelter["incoming"] < quantity:
            raise ApiError(409, "INSUFFICIENT_STOCK_OR_DEMAND", "The shelter allocation is no longer available.")
        shelter["incoming"] -= quantity
        shelter["delivered"] += quantity

    run["status"] = target
    run["version"] += 1
    return run


def board(state, actor, role):
    if role == "COORDINATOR":
        hubs, shelters, runs = state["hubs"], state["shelters"], state["runs"]
        selection, results = recommend(state), comparison()
    else:
        hubs, shelters = [], []
        runs = [run for run in state["runs"] if run["status"] == "OPEN" or run["assigneeUserId"] == actor]
        selection, results = None, None
    return {
        "viewer": {"userId": actor, "role": role}, "hubs": hubs, "shelters": shelters,
        "recommendation": selection, "comparison": results, "runs": runs,
    }
