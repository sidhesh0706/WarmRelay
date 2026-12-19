"""Allocation and dispatch rules for the bounded winter relief scenario."""

from datetime import datetime
from decimal import Decimal
from functools import cache
from typing import NamedTuple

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


def route_minutes(state, hub_id, shelter, now):
    routes = state.get("travelMinutes", TRAVEL_MINUTES)
    minutes = routes.get(hub_id, {}).get(shelter["id"])
    if (isinstance(minutes, bool) or not isinstance(minutes, (int, Decimal))
            or minutes <= 0 or minutes != int(minutes)):
        return None
    cutoff = datetime.fromisoformat(shelter["intakeCutoffAt"])
    return int(minutes) if (cutoff - now).total_seconds() >= minutes * 60 else None


class OfferCapacity(NamedTuple):
    stock: dict
    demand: dict
    open_pairs: set
    claimable: set


def offer_capacity(state, now):
    """Account for open offers in publication order without moving physical stock."""
    stock = {h["id"]: h["available"] for h in state["hubs"]}
    demand = {s["id"]: s["unallocated"] for s in state["shelters"]}
    shelters = {s["id"]: s for s in state["shelters"]}
    pairs, valid = set(), set()
    for run in state["runs"]:
        if run["status"] != "OPEN":
            continue
        h, s = run["hub"]["id"], run["shelter"]["id"]
        if (h, s) in pairs:
            continue
        pairs.add((h, s))
        if (run["quantity"] != BUNDLE_SIZE or stock.get(h, 0) < BUNDLE_SIZE
                or demand.get(s, 0) < BUNDLE_SIZE
                or route_minutes(state, h, shelters[s], now) != run["estimatedMinutes"]):
            continue
        stock[h] -= BUNDLE_SIZE
        demand[s] -= BUNDLE_SIZE
        valid.add(run["id"])
    return OfferCapacity(stock, demand, pairs, valid)


def allocation_plan(state, *, now=None, first_come=False):
    """Return one parallel dispatch batch, with at most one open offer per pair."""
    if now is None:
        now = datetime.fromisoformat(state["scenarioTime"])
    stock, demand, pairs, _ = offer_capacity(state, now)
    candidates = []
    for shelter in state["shelters"]:
        sid = shelter["id"]
        if demand[sid] < BUNDLE_SIZE:
            continue
        if first_come:
            tier = (state.get("requestOrder", REQUEST_ORDER).get(sid, float("inf")), sid)
        else:
            tier = (PRIORITY[shelter["priority"]], datetime.fromisoformat(shelter["intakeCutoffAt"]))
        for hid in stock:
            if stock[hid] < BUNDLE_SIZE or (hid, sid) in pairs:
                continue
            minutes = route_minutes(state, hid, shelter, now)
            if minutes is not None:
                candidates.append((tier, minutes, sid, hid))
    candidates.sort()

    # For each feasible edge, compare taking it with skipping it. Memoize only
    # within this small snapshot. Earlier tiers dominate all later tiers.
    hubs, shelters = sorted(stock), sorted(demand)
    tiers = sorted({edge[0] for edge in candidates})

    @cache
    def solve(i, supply, needs):
        if i == len(candidates):
            return (0,) * len(tiers), 0, ()
        tier, minutes, sid, hid = candidates[i]
        h, s = hubs.index(hid), shelters.index(sid)
        if not supply[h] or not needs[s]:
            return solve(i + 1, supply, needs)
        left, unmet = list(supply), list(needs)
        left[h] -= 1
        unmet[s] -= 1
        counts, cost, edges = solve(i + 1, tuple(left), tuple(unmet))
        counts = list(counts)
        counts[tiers.index(tier)] -= 1  # Minimize negative counts, then travel, then edge order.
        take = tuple(counts), cost + minutes, (i,) + edges
        if first_come:  # FCFS takes the nearest feasible hub immediately.
            return take
        return min(take, solve(i + 1, supply, needs))

    supply = tuple(int(stock[h] // BUNDLE_SIZE) for h in hubs)
    needs = tuple(int(demand[s] // BUNDLE_SIZE) for s in shelters)
    _, _, chosen = solve(0, supply, needs)
    return [{"hubId": hid, "shelterId": sid, "quantity": BUNDLE_SIZE, "estimatedMinutes": minutes}
            for _, minutes, sid, hid in (candidates[i] for i in chosen)]


def recommend(state, *, now=None, first_come=False):
    plan = allocation_plan(state, now=now, first_come=first_come)
    if not plan:
        return None
    choice = plan[0]
    name = next(s["name"] for s in state["shelters"] if s["id"] == choice["shelterId"])
    reason = "the earliest feasible request" if first_come else "the highest urgency among feasible destinations"
    return {**choice, "reason": f"{name} has {reason}."}


def comparison(state=None):
    """Compare the same parallel batch for each policy. API v1 uses the initial fixture."""
    if state is None:
        state = initial_state()
    urgent = {s["id"] for s in state["shelters"] if s["priority"] in ("CRITICAL", "HIGH")}
    metrics = {}
    for key, first_come in (("priorityFirst", False), ("firstComeFirstServed", True)):
        plan = allocation_plan(state, first_come=first_come)
        metrics[key] = {
            "urgentBlanketsAllocated": sum(r["quantity"] for r in plan if r["shelterId"] in urgent),
            "totalBlanketsAllocated": sum(r["quantity"] for r in plan),
            "estimatedMinutes": sum(r["estimatedMinutes"] for r in plan),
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


def update_demand(state, shelter_id, outstanding, priority, expected_version):
    shelter = next((s for s in state["shelters"] if s["id"] == shelter_id), None)
    if shelter is None:
        raise ApiError(404, "SHELTER_NOT_FOUND", "Refresh the board and select an existing shelter.")
    if shelter.get("demandVersion", 0) != expected_version:
        raise ApiError(409, "DEMAND_STALE", "Demand changed. Refresh and review the latest figures.")
    if outstanding < shelter["incoming"]:
        raise ApiError(409, "DEMAND_COMMITTED", "Outstanding demand must cover all incoming blankets.")

    shelter["unallocated"] = outstanding - shelter["incoming"]
    shelter["priority"] = priority
    shelter["demandVersion"] = expected_version + 1

    # Physical counters already exclude committed trips. Replan without soft holds
    # so a newly urgent destination can displace an unclaimed lower-priority trip.
    plan = allocation_plan({**state, "runs": []})
    routes = {(r["hubId"], r["shelterId"]): r["estimatedMinutes"] for r in plan}
    withdrawn = []
    for run in state["runs"]:
        if run["status"] != "OPEN":
            continue
        pair = run["hub"]["id"], run["shelter"]["id"]
        if (pair not in routes or run["quantity"] != BUNDLE_SIZE
                or routes[pair] != run["estimatedMinutes"]):
            withdrawn.append(run["id"])
        else:
            del routes[pair]
            if pair[1] == shelter_id:
                run["version"] += 1  # Require a fresh view of the edited request.
    if withdrawn:
        state.setdefault("withdrawnOfferIds", []).extend(withdrawn)
        state["runs"] = [r for r in state["runs"] if r["id"] not in withdrawn]
    return {"shelter": shelter, "withdrawnOfferIds": withdrawn,
            "recommendation": recommend(state)}


def apply_action(state, run_id, action, expected_version, actor):
    run = next((item for item in state["runs"] if item["id"] == run_id), None)
    if run is None:
        if action == "CLAIM" and run_id in state.get("withdrawnOfferIds", ()):
            raise ApiError(409, "RECOMMENDATION_STALE", "Offer withdrawn. Refresh to see current offers.")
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
        now = datetime.fromisoformat(state["scenarioTime"])
        if run_id not in offer_capacity(state, now).claimable:
            raise ApiError(409, "RECOMMENDATION_STALE", "This offer is no longer feasible. Refresh and try again.")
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
        # A completed trip reduces outstanding demand. Reject edits from older forms.
        shelter["demandVersion"] = shelter.get("demandVersion", 0) + 1

    run["status"] = target
    run["version"] += 1
    return run


def board(state, actor, role):
    if role == "COORDINATOR":
        hubs, shelters, runs = state["hubs"], state["shelters"], state["runs"]
        selection, results = recommend(state), comparison()
    else:
        hubs, shelters = [], []
        valid = offer_capacity(state, datetime.fromisoformat(state["scenarioTime"])).claimable
        runs = [run for run in state["runs"] if run["id"] in valid or run["assigneeUserId"] == actor]
        selection, results = None, None
    return {
        "viewer": {"userId": actor, "role": role}, "hubs": hubs, "shelters": shelters,
        "recommendation": selection, "comparison": results, "runs": runs,
    }
