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

The offline transaction tests use real handler, repository and SDK serialization code with a locked table double. A barrier forces two independent requests to attempt the same revision. These tests exercise application behavior and simulate AWS failure responses. The 900 repeated transaction test executions used this local double. The live AWS results below are a separate verification.

## Limits

The clock and routes are synthetic. API v1 cannot edit either. If an operator changes a route ETA outside the API, the old OPEN offer becomes unclaimable and still blocks duplicate publication on that pair. Coordinate a demo reset for such fixture changes. A publish body carries only the pair, so the server cannot distinguish two identical valid suggestions separated by a reset. Refresh clients after resets and discard pending requests.

Every write contends on one snapshot. Run history must stay within the [DynamoDB item size limit](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html). Receipts are separate and persist across resets. This design is scoped to a bounded demo.


## PR #1 review and live AWS verification

On December 17, 2026, PR #1 was reviewed and merged at commit `43f499e10e7808a95b7502d0c1b5295f164a5d4c`. The review checked the policy ranking and capacity accounting, the exact initial API fixture, state-transition ownership and version rules, the two conditional DynamoDB writes, actor/generation-scoped receipt keys, input validation, JWT role handling, and the existing least-privilege Lambda role. No blocking defect was found. All 36 local tests passed, including comparison against independent exhaustive assignments across 256 route/stock configurations. SAM lint and build passed.

The merged code was deployed to `warmrelay-dev` in `ap-south-1`. CloudFormation finished at `UPDATE_COMPLETE`. All stack outputs (API URL, user pool, public app client and table identifier) matched the pre-deployment values. CORS origins were carried forward. No resources were replaced.

The authenticated live check used three existing Cognito users, the deployed HTTP API, and strongly consistent reads and scans of the actual DynamoDB table. It ran three isolated synthetic fixture generations on December 17 around 09:50–09:52 IST. A separate operator query confirmed the final state and CloudWatch counts. The test runner exited successfully.

| Live AWS test | Observed result |
| --- | --- |
| Authentication and authorization | All three users signed in with Cognito. Missing bearer, invalid bearer, and genuine ID token each returned 401. Role-specific boards matched the contract. Cross-role writes and non-owner cancellation returned 403. Local browser CORS preflight accepted Authorization, Content-Type and Idempotency-Key. |
| Initial allocation | Full response matched the documented v1 coordinator fixture. Priority allocated 10 urgent blankets at 18 minutes versus FCFS 0 urgent at 7 minutes. Both allocated 10 total. A different offered pair returned 409 RECOMMENDATION_STALE. |
| Duplicate publication | Two concurrent distinct UUIDs returned 201 and 409 RECOMMENDATION_STALE. A sequential duplicate was also rejected. Exactly one OPEN offer existed, with 10 available and 0 reserved. |
| Claim contention | Two independent volunteer access tokens submitted the same UUID concurrently. One returned 200, the other 409 ALREADY_CLAIMED. One assignee, 10 reserved, and 10 incoming were recorded. The losing volunteer could no longer see the run. |
| Idempotency | Replays preserved the original status and full response. A reused key with changed input returned 409 IDEMPOTENCY_KEY_REUSED. Two concurrent replacement publications using the same UUID returned identical 201 responses for a single run. Replaying the first cancellation after the replacement claim left the replacement intact. |
| Cancellation and recovery | Cancellation restored 10 available and 10 unallocated. A replacement was recommended, claimed by the other volunteer, picked up and delivered. Post-pickup cancellation returned 409 INVALID_TRANSITION. Final incoming was 0 and delivered was 10. |
| Constrained routes | With 10 blankets at each hub and East closing in nine minutes, the deployed planner recommended North via hub 1 (18 minutes), then East via hub 2 (8 minutes). Both simultaneous claims returned 200, with 20 reserved and 20 incoming. |
| Cancellation versus pickup | In the constrained fixture, concurrent requests on the same run/version returned 200 and 409 STALE_VERSION. Pickup won (IN_TRANSIT). Counters and ownership remained consistent. |
| Obsolete offer | A maintenance fixture with a legacy OPEN offer and changed ETA was invisible to volunteers. Claim returned 409 RECOMMENDATION_STALE. Full DynamoDB state was unchanged, with revision 0 and zero receipts. |
| DynamoDB and conservation | Baseline committed exactly seven receipts with revisions 1 through 7, and conserved all 16 blankets. The constrained fixture committed exactly five receipts with revisions 1 through 5, conserving all 20 blankets. Each receipt matched the expected actor, operation, request fingerprint, HTTP status and payload. Audit also checked every shelter's demand and every hub's reservations against the runs, including in-transit stock. |

CloudWatch independently recorded four RECOMMENDATION_STALE, one ALREADY_CLAIMED, two STALE_VERSION, one IDEMPOTENCY_KEY_REUSED, three FORBIDDEN, one INVALID_TRANSITION and one UNAUTHENTICATED application log events. Gateway-rejected tokens can be rejected before Lambda and therefore do not appear in its logs.

The real parallel HTTP tests establish externally visible outcomes and observed stored receipts. They do not force both Lambda invocations to read the same snapshot revision. The local synchronized tests provide that controlled interleaving and simulate transport failures, conflict exhaustion and generation changes.

After testing, the operator restored the initial scenario with a fresh generation and revision 0, zero runs, 16 available blankets, zero reserved/incoming/delivered, and original unmet demand. A fresh authenticated GET and an independent DynamoDB read both verified the reset. The 12 committed receipts from the two write fixtures remain in the table for audit. The three demo account passwords were preserved.

To reproduce during coordinated maintenance, start with a clean demo and use the private credentials file outside the repository:

```powershell
python -m scripts.check_intelligence_live --profile warmrelay --region ap-south-1 --stack warmrelay-dev --credentials-file "C:\path\to\private\demo-accounts.json"
```

The script installs controlled fixtures in the existing fictional scenario, exercises the public API, and restores the initial fixture in its cleanup block. No live user or volunteer data should be present.

## Adaptive shelter demand

[Deployed verification and sanitized transaction evidence](adaptive-demand-verification.md) cover both live race outcomes and the hosted editor.

The [coordinator API](api-contract.md#post-v1sheltersshelteriddemand-200) updates remaining need. The allocator runs on available stock and unallocated demand with OPEN holds temporarily ignored. It retains one matching offer per selected route with the correct bundle and ETA. This lets a higher priority request displace a competing offer even at another shelter. Reapplying retained holds yields the next publishable recommendation. No automatic dispatch occurs. Scenario Lab and the initial-fixture comparison stay fixed.

The existing transaction writes the revised state and actor-scoped receipt together. A revision conflict reruns validation against fresh counters. If the claim wins, the edit must cover its incoming quantity. If the edit wins, an old claim for the affected offer fails on withdrawal or changed run version. Delivery reduces outstanding and advances the shelter version to prevent an older edit from restoring delivered demand. Cancellation returns the reservation to available stock and adds the same amount back to unallocated demand.

Withdrawn IDs remain internal to the bounded scenario so a stale claim gets a useful conflict. Like run history, these grow in the single state item. Long-running deployments would need retention or archival. Existing shelters need no migration. After review, release the API route before the editor.

### Reproduce locally

From the repository root with Python 3.13 in a virtual environment, SAM CLI and Node 22, run the following. No AWS credentials or shared demo reset are needed for the tests.

```sh
python -m pip install -r backend/requirements.txt
python -m unittest discover -s tests -v
sam validate --lint --region ap-south-1
cd frontend
npm ci
npx playwright install chromium
npm test -- --workers=2
npm run build
```

For installed Edge on Windows, set `$env:WARMRELAY_BROWSER_CHANNEL='msedge'` in PowerShell instead of installing Chromium. The transaction tests use the repository with a local atomic table and synchronized competing writes. The browser adapter test intercepts Cognito and API calls. Neither establishes live AWS behavior.

After review, use an isolated initialized environment for acceptance. Publish North and keep its volunteer tab open. Lower North to STANDARD with 10 outstanding. Confirm East becomes recommended and the previous North ID cannot be claimed. Publish and claim East. Confirm a total of 9 is rejected, then set 17 and check 10 incoming and 7 unallocated. Cancel and confirm 17 unallocated, zero incoming and 16 available across hubs. Publish the replacement, claim, pick up and deliver. Verify 6 available, zero reserved, 10 delivered and 7 still unallocated at East.
