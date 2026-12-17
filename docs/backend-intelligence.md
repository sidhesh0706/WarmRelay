# Allocation and transaction review

## Reproduce the comparison

Run `python -m scripts.benchmark` from the repository root with Python 3.13. It prints stable JSON and needs no AWS credentials. Install the pinned SDK from `backend/requirements.txt` for `python -m unittest discover -s tests -v`.

Each case starts at 02:30 UTC on December 17. Both policies see identical stock, unmet demand, route times and inclusive intake deadlines. Each plans one simultaneous dispatch batch with at most one ten-blanket offer per hub and shelter pair. Blankets cannot be pooled across hubs. A route must have a positive whole-minute ETA. Missing roads are impassable.

- FCFS processes Market, East, then North in request order, taking the nearest feasible hub for each bundle.
- Priority considers every feasible combination in this small network. It maximizes bundles in each urgency tier in order, with earlier deadlines first within a tier. Equal coverage favors the lowest sum of travel minutes, then stable route ordering. A memoized search compares including and skipping each route. Its worst case grows exponentially with route count. The demo has six routes and at most 64 subsets.
- Urgent means CRITICAL or HIGH. Times sum travel across trips. They exclude waiting, handling and traffic and do not measure elapsed completion time. The benchmark measures proposed allocations before claims. It assumes a volunteer for each trip.

| Fixture | Urgent blankets priority / FCFS | Total blankets priority / FCFS | Travel minutes priority / FCFS |
| --- | ---: | ---: | ---: |
| Demo | 10 / 0 | 10 / 10 | 18 / 7 |
| Fragmented stock | 0 / 0 | 0 / 0 | 0 / 0 |
| Critical closed | 10 / 0 | 10 / 10 | 13 / 7 |
| Exact cutoff | 10 / 0 | 10 / 10 | 18 / 7 |
| Two hubs | 20 / 10 | 20 / 20 | 24 / 15 |
| Only one hub reaches East | 20 / 10 | 20 / 20 | 26 / 15 |
| Blocked roads | 20 / 10 | 20 / 20 | 24 / 18 |
| Partially satisfied | 10 / 10 | 30 / 30 | 35 / 35 |
| Ample stock | 20 / 20 | 30 / 30 | 26 / 26 |
| All standard | 0 / 0 | 10 / 10 | 18 / 7 |
| All closed | 0 / 0 | 0 / 0 | 0 / 0 |
| First request urgent | 10 / 10 | 10 / 10 | 18 / 7 |
| **Sum** | **130 / 70** | **170 / 170** | **220 / 144** |

These 12 hand-selected fixtures illustrate tradeoffs. They cannot predict real-world impact. Priority assigns 60 more urgent blankets at a cost of 76 extra travel minutes. In the all-standard case the earlier intake cutoff costs 11 minutes with no urgent benefit. The API comparison stays fixed to the demo row for compatibility.

In the East cutoff case, East closes in nine minutes. Hub 2 can reach North in 11 minutes or East in eight. Hub 1 can reach North in 18 minutes but misses East by four minutes. Assigning Hub 1 to North preserves the only timely route to East. The tests independently enumerate assignments for all 64 road subsets across four stock configurations with one bundle of demand per shelter.

## State and write guarantees

1. GET returns the first priority choice or null. OPEN offers consume planning capacity only. Publish recomputes the choice on the current snapshot. A duplicate or obsolete pair gets the existing 409 RECOMMENDATION_STALE. Two different pairs can coexist if stock and demand cover both.
2. Claim checks ownership conflicts, run version, status, physical capacity, ETA and intake deadline against the scenario clock. Existing offers take precedence in publication order. Volunteers see only claimable OPEN offers and their own runs. The coordinator retains the full run history. Only a successful claim moves inventory into reserved and demand into incoming.
3. The repository reads the state and receipt consistently. A [DynamoDB transaction](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_TransactWriteItems.html) compares generation and revision, replaces the snapshot and inserts a receipt only if absent. A conflict retries from fresh state up to seven total attempts with jitter. Known validation failures stop immediately. A generation change during a retry aborts the write.
4. A receipt belongs to the scenario generation, authenticated actor and UUID. A matching operation and canonical body replays the original status and response, even after later actions. Different input gets 409 IDEMPOTENCY_KEY_REUSED. A transport failure can leave the outcome uncertain. Retry with the same key and payload, then refresh state. Failed domain checks create no receipt.
5. Cancellation before pickup releases both counters once. The next recommendation can change destinations or become null. The coordinator publishes a replacement explicitly. Pickup removes reserved stock, and delivery moves incoming to delivered. Conservation checks count available, reserved, in-transit and delivered blankets exactly once.

The offline transaction tests use real handler, repository and SDK serialization code with a locked table double. A barrier forces two independent requests to attempt the same revision. These tests exercise application behavior and simulate AWS failure responses. Live results in the README refer to the original deployment.

## Limits

The clock and routes are synthetic. API v1 cannot edit either. If an operator changes a route ETA outside the API, the old OPEN offer becomes unclaimable and still blocks duplicate publication on that pair. Coordinate a demo reset for such fixture changes. A publish body carries only the pair, so the server cannot distinguish two identical valid suggestions separated by a reset. Refresh clients after resets and discard pending requests.

Every write contends on one snapshot. Run history must stay within the [DynamoDB item size limit](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html). Receipts are separate and persist across resets. This design is scoped to a bounded demo.
