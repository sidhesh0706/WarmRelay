"""Validate fictional inputs and evaluate bounded offline dispatch batches.

No AWS imports, credentials, or requests. Run from the repository root.
"""
import argparse
import copy
import hashlib
import json
import re
from collections import Counter
from datetime import datetime, timedelta, timezone
from itertools import combinations, permutations
from pathlib import Path

from backend.warmrelay.domain import BUNDLE_SIZE, PRIORITY, allocation_plan


SCHEMA_VERSION = 1
START = datetime(2026, 12, 19, 2, 30, tzinfo=timezone.utc)
METRICS = ("urgentBlanketsAllocated", "totalBlanketsAllocated", "estimatedMinutes")
POLICIES = ("priorityFirst", "firstComeFirstServed")
DISRUPTIONS = ("none", "delay", "closure", "shortage", "cancellation")


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fields(value, expected):
    require(isinstance(value, dict) and set(value) == set(expected.split()), "unexpected object fields")


def integer(value, low, high):
    require(type(value) is int and low <= value <= high, f"expected integer {low}–{high}")
    return value


def array(value, low, high):
    require(isinstance(value, list) and low <= len(value) <= high, f"expected array length {low}–{high}")
    return value


def validate(row):
    fields(row, "name hubs shelters routes volunteers disruption")
    name = row["name"]
    require(isinstance(name, str) and 1 <= len(name.strip()) <= 100 and name.isprintable(), "invalid name")
    for hub in array(row["hubs"], 2, 2):
        fields(hub, "stock")
        integer(hub["stock"], 0, 40)
    for shelter in array(row["shelters"], 3, 3):
        fields(shelter, "demand priority deadline")
        integer(shelter["demand"], 0, 40)
        require(shelter["priority"] in PRIORITY, "invalid shelter priority")
        integer(shelter["deadline"], 0, 90)
    for route_row in array(row["routes"], 2, 2):
        for eta in array(route_row, 3, 3):
            if eta is not None:
                integer(eta, 1, 60)
    for volunteer in array(row["volunteers"], 1, 6):
        fields(volunteer, "available capacity")
        require(type(volunteer["available"]) is bool, "invalid availability")
        integer(volunteer["capacity"], 0, 30)
    disruption = row["disruption"]
    fields(disruption, "type hub shelter value")
    kind = disruption["type"]
    require(kind in DISRUPTIONS, "invalid disruption")
    h, s, value = disruption["hub"], disruption["shelter"], disruption["value"]
    if kind in ("delay", "closure"):
        integer(h, 0, 1)
        integer(s, 0, 2)
        require(row["routes"][h][s] is not None, "disruption must target an open road")
        integer(value, 1, 30) if kind == "delay" else integer(value, 0, 0)
    elif kind == "shortage":
        integer(h, 0, 1)
        integer(s, 0, 0)
        integer(value, 1, row["hubs"][h]["stock"])
    elif kind == "cancellation":
        integer(h, 0, len(row["volunteers"]) - 1)
        integer(s, 0, 0)
        integer(value, 0, 0)
        volunteer = row["volunteers"][h]
        require(volunteer["available"] and volunteer["capacity"] >= BUNDLE_SIZE, "withdrawal needs an eligible volunteer")
    else:
        for v in (h, s, value):
            integer(v, 0, 0)
    return row


def disrupted(scenario, event):
    result = copy.deepcopy(scenario)
    h, s, value = event["hub"], event["shelter"], event["value"]
    kind = event["type"]
    if kind == "closure":
        result["routes"][h][s] = None
    elif kind == "delay":
        result["routes"][h][s] += value
    elif kind == "shortage":
        result["hubs"][h]["stock"] -= value
    elif kind == "cancellation":
        result["volunteers"][h]["available"] = False
    return result


def eligible(scenario):
    return sum(v["available"] and v["capacity"] >= BUNDLE_SIZE for v in scenario["volunteers"])


def check_plan(scenario, offers):
    """Verify physical and temporal bounds on each computed dispatch."""
    require(len(offers) <= eligible(scenario), "volunteer capacity exceeded")
    stock = [hub["stock"] for hub in scenario["hubs"]]
    demand = [shelter["demand"] for shelter in scenario["shelters"]]
    pairs = set()
    for offer in offers:
        h, s = offer["hub"], offer["shelter"]
        integer(h, 0, 1)
        integer(s, 0, 2)
        require((h, s) not in pairs, "duplicate route")
        pairs.add((h, s))
        eta = scenario["routes"][h][s]
        require(eta is not None and eta == offer["minutes"] <= scenario["shelters"][s]["deadline"],
                "route closed or missed intake")
        stock[h] -= BUNDLE_SIZE
        demand[s] -= BUNDLE_SIZE
    require(min(stock + demand) >= 0, "stock or demand exceeded")


def constrained_priority(scenario, limit):
    """Minimize the live policy's lexicographic objective over at most 64 route sets."""
    hubs, shelters = scenario["hubs"], scenario["shelters"]
    edges = sorted(
        ((PRIORITY[shelters[s]["priority"]], shelters[s]["deadline"]), minutes, s, h)
        for h, row in enumerate(scenario["routes"]) for s, minutes in enumerate(row)
        if minutes is not None and minutes <= shelters[s]["deadline"]
    )
    tiers = sorted({edge[0] for edge in edges})

    def feasible(plan):
        supply = Counter(h for _, _, _, h in plan)
        needs = Counter(s for _, _, s, _ in plan)
        return (all(n * BUNDLE_SIZE <= hubs[h]["stock"] for h, n in supply.items())
                and all(n * BUNDLE_SIZE <= shelters[s]["demand"] for s, n in needs.items()))

    def score(plan):
        counts = Counter(edge[0] for edge in plan)
        return tuple(-counts[t] for t in tiers), sum(edge[1] for edge in plan), plan

    plans = (plan for n in range(min(limit, len(edges)) + 1)
             for plan in combinations(edges, n) if feasible(plan))
    best = min(plans, key=score)
    return [{"hub": h, "shelter": s, "minutes": minutes} for _, minutes, s, h in best]


def evaluate(scenario, request_order=(0, 1, 2), *, legacy_cap=False):
    """Replan binding priority batches. Greedy FCFS stops at the last available trip."""
    state = {
        "scenarioTime": START.isoformat(),
        "hubs": [
            {"id": f"h{i}", "available": hub["stock"]}
            for i, hub in enumerate(scenario["hubs"])
        ],
        "shelters": [
            {"id": f"s{i}", "priority": shelter["priority"], "unallocated": shelter["demand"],
             "intakeCutoffAt": (START + timedelta(minutes=shelter["deadline"])).isoformat()}
            for i, shelter in enumerate(scenario["shelters"])
        ],
        "travelMinutes": {
            f"h{i}": {f"s{j}": eta for j, eta in enumerate(routes) if eta is not None}
            for i, routes in enumerate(scenario["routes"])
        },
        "requestOrder": {f"s{shelter}": index for index, shelter in enumerate(request_order)},
        "runs": [],
    }
    result = {}
    limit = eligible(scenario)
    for policy in POLICIES:
        unconstrained = allocation_plan(state, first_come=policy == "firstComeFirstServed")
        offers = [
            {"hub": int(run["hubId"][1:]), "shelter": int(run["shelterId"][1:]),
             "minutes": run["estimatedMinutes"]}
            for run in unconstrained[:limit]
        ]
        # An optimum that already fits remains optimal under the extra constraint.
        if policy == "priorityFirst" and not legacy_cap and 0 < limit < len(unconstrained):
            offers = constrained_priority(scenario, limit)
        check_plan(scenario, offers)
        urgent = sum(scenario["shelters"][offer["shelter"]]["priority"] != "STANDARD" for offer in offers)
        result[policy] = {
            "urgentBlanketsAllocated": urgent * BUNDLE_SIZE,
            "totalBlanketsAllocated": len(offers) * BUNDLE_SIZE,
            "estimatedMinutes": sum(offer["minutes"] for offer in offers),
            "uncappedTrips": len(unconstrained),
            "offers": offers,
        }
    return result


def variant(scenario, event):
    snapshot = disrupted(scenario, event)
    return {"event": event, "policies": evaluate(snapshot)}


def compile_case(scenario):
    # Fixed two-by-three inputs keep the search below 2**6 route subsets.
    baseline = {"type": "none", "hub": 0, "shelter": 0, "value": 0}
    variants = {
        "baseline": variant(scenario, baseline),
        "scripted": variant(scenario, scenario["disruption"]),
    }
    for h, routes in enumerate(scenario["routes"]):
        stock = scenario["hubs"][h]["stock"]
        if stock:
            variants[f"shortage-{h}"] = variant(scenario, {
                "type": "shortage", "hub": h, "shelter": 0, "value": min(stock, 5),
            })
        for s, eta in enumerate(routes):
            if eta is not None:
                for kind, value in (("closure", 0), ("delay", 15)):
                    variants[f"{kind}-{h}-{s}"] = variant(scenario, {
                        "type": kind, "hub": h, "shelter": s, "value": value,
                    })
    for i, volunteer in enumerate(scenario["volunteers"]):
        if volunteer["available"] and volunteer["capacity"] >= BUNDLE_SIZE:
            variants[f"cancellation-{i}"] = variant(scenario, {
                "type": "cancellation", "hub": i, "shelter": 0, "value": 0,
            })
    return {"id": digest({k: v for k, v in scenario.items() if k != "name"})[:16],
            "scenario": scenario, "variants": variants}


def totals(cases, mode):
    return {policy: {metric: sum(case["variants"][mode]["policies"][policy][metric] for case in cases)
                     for metric in METRICS} for policy in POLICIES}


def outcomes(cases, mode):
    counts = {"priorityHigher": 0, "equal": 0, "fcfsHigher": 0}
    for case in cases:
        results = case["variants"][mode]["policies"]
        difference = results["priorityFirst"]["urgentBlanketsAllocated"] - results["firstComeFirstServed"]["urgentBlanketsAllocated"]
        key = "priorityHigher" if difference > 0 else "fcfsHigher" if difference < 0 else "equal"
        counts[key] += 1
    return counts


def coverage(cases):
    scenarios = [case["scenario"] for case in cases]
    return {
        "priorityCounts": dict(Counter(shelter["priority"] for case in scenarios for shelter in case["shelters"])),
        "prioritySortedRequestCases": sum(
            [PRIORITY[s["priority"]] for s in case["shelters"]]
            == sorted(PRIORITY[s["priority"]] for s in case["shelters"]) for case in scenarios
        ),
        "closedRoadCases": sum(any(eta is None for routes in case["routes"] for eta in routes)
                               for case in scenarios),
        "lateRoadCases": sum(any(eta is not None and eta > case["shelters"][s]["deadline"]
                                 for routes in case["routes"] for s, eta in enumerate(routes))
                             for case in scenarios),
        "aggregateStockShortageCases": sum(sum(h["stock"] for h in case["hubs"])
                                           < sum(s["demand"] for s in case["shelters"]) for case in scenarios),
        "fragmentedStockCases": sum(any(0 < h["stock"] < BUNDLE_SIZE for h in case["hubs"])
                                    for case in scenarios),
        "noEligibleVolunteerCases": sum(eligible(case) == 0 for case in scenarios),
        "capacityLimitedCases": sum(any(v["available"] and v["capacity"] < BUNDLE_SIZE for v in case["volunteers"])
                                    for case in scenarios),
    }


def sensitivity(cases):
    """Test all FCFS arrival orders without inventing additional dataset rows."""
    trials = [
        {"variants": {"baseline": {"policies": evaluate(case["scenario"], order)}}}
        for case in cases for order in permutations(range(3))
    ]
    return {"trials": len(trials), "totals": totals(trials, "baseline"), "outcomes": outcomes(trials, "baseline")}


def completion(row):
    """Accept input JSON or a documented instruction dataset completion column."""
    if isinstance(row, dict) and "hubs" in row:
        return row
    require(isinstance(row, dict), "invalid exported row")
    for key in ("completion", "response", "output", "original_completion"):
        if key in row:
            value = row[key]
            if isinstance(value, str):
                value = value.strip()
                # Accept a single JSON code fence, without repairing data or
                # extracting fragments from explanatory prose.
                fenced = re.fullmatch(r"```(?:json)?\s*([\s\S]*?)\s*```", value, re.IGNORECASE)
                return json.loads(fenced.group(1) if fenced else value)
            return value
    raise ValueError("missing completion column")


def build(rows, provenance):
    cases, rejected, seen = [], [], set()
    for index, raw in enumerate(rows, 1):
        try:
            scenario = validate(completion(raw))
            key = canonical({k: v for k, v in scenario.items() if k != "name"})
            require(key not in seen, "duplicate operational inputs")
            seen.add(key)
        except (ValueError, TypeError, KeyError) as error:
            rejected.append({"row": index, "reason": str(error)})
            continue
        cases.append(compile_case(scenario))
    return {
        "schemaVersion": SCHEMA_VERSION,
        "provenance": provenance,
        "validation": {"received": len(rows), "accepted": len(cases), "rejected": rejected,
                       "sourceSha256": digest(rows),
                       "disruptionCounts": dict(Counter(c["scenario"]["disruption"]["type"] for c in cases)),
                       "coverage": coverage(cases)},
        "totals": {mode: totals(cases, mode) for mode in ("baseline", "scripted")},
        "outcomes": {mode: outcomes(cases, mode) for mode in ("baseline", "scripted")},
        "requestOrderSensitivity": sensitivity(cases),
        "cases": cases,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="JSONL file of original scenario inputs or exported completions")
    parser.add_argument("--provenance", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=Path("frontend/src/scenario-lab/dataset.json"))
    args = parser.parse_args()
    rows = [json.loads(line) for line in args.source.read_text(encoding="utf-8-sig").splitlines() if line.strip()]
    report = build(rows, json.loads(args.provenance.read_text(encoding="utf-8-sig")))
    if not report["cases"]:
        raise SystemExit("No compatible scenarios. Check the export and validation errors.")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=True, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "cases"}, indent=2))


if __name__ == "__main__":
    main()
