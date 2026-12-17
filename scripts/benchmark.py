"""Reproduce one simultaneous dispatch batch per synthetic scenario, offline."""

import json

from backend.warmrelay.domain import comparison, initial_state


def scenario(stock=(10, 6), demand=(10, 10, 10), *, routes=None, cutoffs=None, priorities=None):
    state = initial_state()
    for hub, available in zip(state["hubs"], stock, strict=True):
        hub["available"] = available
    for shelter, quantity in zip(state["shelters"], demand, strict=True):
        shelter["unallocated"] = quantity
    if routes is not None:
        state["travelMinutes"] = routes
    for index, cutoff in (cutoffs or {}).items():
        state["shelters"][index]["intakeCutoffAt"] = f"2026-12-17T02:{cutoff:02d}:00Z"
    for index, priority in (priorities or {}).items():
        state["shelters"][index]["priority"] = priority
    return state


def scenarios():
    return {
        "demo": scenario(),
        "fragmented_stock": scenario(stock=(9, 9)),
        "critical_closed": scenario(cutoffs={0: 40}),
        "exact_cutoff": scenario(cutoffs={0: 48}),
        "two_hubs": scenario(stock=(10, 10)),
        "only_one_hub_reaches_east": scenario(stock=(10, 10), cutoffs={2: 39}),
        "blocked_roads": scenario(stock=(10, 10), routes={
            "hub-01": {"shelter-02": 7, "shelter-03": 13},
            "hub-02": {"shelter-01": 11},
        }),
        "partially_satisfied": scenario(stock=(20, 10), demand=(9, 20, 10)),
        "ample_stock": scenario(stock=(20, 20)),
        "all_standard": scenario(priorities={0: "STANDARD", 2: "STANDARD"}),
        "all_closed": scenario(cutoffs={0: 31, 1: 31, 2: 31}),
        "first_request_urgent": scenario(priorities={1: "HIGH"}),
    }


def benchmark():
    cases = {name: comparison(state) for name, state in scenarios().items()}
    example = cases["demo"]
    totals = {policy: {metric: sum(case[policy][metric] for case in cases.values())
                       for metric in metrics} for policy, metrics in example.items()}
    return {"cases": cases, "totals": totals}


if __name__ == "__main__":
    print(json.dumps(benchmark(), indent=2, sort_keys=True))
