# Adaptive demand verification

On 19 December 2026, [PR #9](https://github.com/sidhesh0706/WarmRelay/pull/9) merged at `5578353`. The authenticated [WarmRelay app](https://main.d1ay6pr129wze4.amplifyapp.com/) now supports coordinator edits. See the [request and response contract](api-contract.md#post-v1sheltersshelteriddemand-200).

## Deployed release

- CloudFormation reported UPDATE_COMPLETE in ap-south-1. The change set modified the HTTP API and Lambda function and added one route permission. No table, Cognito or CORS changes. All four deployed Python modules matched the checkout byte for byte.
- Amplify main job 4 succeeded. All 17 build files and the response at / matched the production build byte for byte.
- Real Cognito access tokens drove HTTPS requests through API Gateway and Lambda. Each checkpoint compared the authenticated board with a consistent DynamoDB read. The audit compared receipt keys, actor, operation, request fingerprint, HTTP status and response against the requests. Revisions were contiguous with exactly one receipt per committed operation.

## Live contention

Both runs started with a new North offer for 10 and raced an edit to zero against a version 1 claim. Two client threads started at a barrier. The second trial reversed client submission order. The observed winners can vary on repeat runs.

| UTC on Dec 19 | Update HTTP | Claim HTTP | Stored revisions | Result |
| --- | --- | --- | --- | --- |
| 12:43:28-29 | 409 DEMAND_COMMITTED | 200 | 1 publish, 2 claim | 6 available, 10 reserved, 10 incoming, no recommendation |
| 12:44:18-19 | 200 | 409 RECOMMENDATION_STALE | 1 publish, 2 update | 16 available, 0 reserved, East recommended |

The live trials establish the outcomes seen by clients and in storage. They cannot establish when each Lambda read its snapshot. A separate local test pauses the first validated request before its conditional write and forces both commit orders for edits to 0 and 17.

## Live workflow evidence

The main fixture ran from 12:43:15 to 12:43:26 UTC. Values below are sanitized projections of HTTP responses and committed receipts. No account identifiers, tokens, request keys or run IDs are included.

| Receipt revisions | Observed HTTP results and state |
| --- | --- |
| 0 | Initial GET 200 recommended North. Demand POST without a token returned 401, volunteer 403 FORBIDDEN, negative demand 400 INVALID_REQUEST. |
| 1-2 | Publish 201. Lowering North from CRITICAL to STANDARD with 10 outstanding returned 200, withdrew its offer and recommended East. Volunteer list emptied. Old claim returned 409 RECOMMENDATION_STALE. |
| 3-5 | Changed input with a used key returned 409 IDEMPOTENCY_KEY_REUSED. Old shelter version returned 409 DEMAND_STALE. Restoring urgency returned 200. Republishing returned 201 with a different ID. Replaying revision 2 returned the original 200 response with no additional write. Editing to 15 returned 200 and retained the offer. |
| 6-7 | Old claim returned 409 STALE_VERSION. Claim at version 2 returned 200. Reducing outstanding to 9 returned 409 DEMAND_COMMITTED. Setting 17 returned 200 with 10 incoming and 7 unallocated. |
| 8-11 | Cancellation 200 restored 17 unallocated. Replacement publish 201, second volunteer claim 200, pickup 200. |
| 12-14 | In transit, reducing to 0 returned 409 DEMAND_COMMITTED. Setting 18 returned 200. Delivery 200 left 8 outstanding. Stale edit returned 409 DEMAND_STALE. Fresh edit to 0 returned 200 and preserved 10 delivered. |

| Revision | Available | Reserved | In transit | Delivered | Physical total | Next |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 0 | 16 | 0 | 0 | 0 | 16 | North |
| 2 | 16 | 0 | 0 | 0 | 16 | East |
| 7 | 6 | 10 | 0 | 0 | 16 | None |
| 8 | 16 | 0 | 0 | 0 | 16 | North |
| 12 | 6 | 0 | 10 | 0 | 16 | None |
| 13 and 14 | 6 | 0 | 0 | 10 | 16 | None |

Incoming counts represent the same reserved or in-transit blankets. Each audit checked these against run ownership by destination and verified nonnegative counters.

## Hosted browser and restoration

At 12:43:56 UTC an Edge session on Amplify committed one edit. Separate volunteer and coordinator contexts signed in through the deployed app. Both board GETs returned 200. The volunteer had no edit controls. The coordinator changed North to 7 outstanding and STANDARD urgency. The POST returned 200, the row displayed both new values and East replaced North in the recommendation. No page errors occurred. The browser used no request interception. Other delivery transitions in this release check were exercised through real HTTP clients.

All four synthetic generations used the existing shared demo key during maintenance. Isolation was by generation and time. The runner restored the original state item including generation and revision after each case and compared the authenticated board with the pre-test board. A final independent DynamoDB read confirmed revision 0, no runs, 16 available and zero reserved, incoming or delivered. The 19 audit receipts remain under separate test generations (14 + 2 + 1 + 2).

## Reproduce only during exclusive maintenance

Coordinate a pause in demo usage. The existing API exposes one shared board, so synthetic state is temporarily visible. Start only with an unused initialized demo. The runner holds the original snapshot in memory. Do not interrupt it. Unexpected revisions or generation changes stop automatic restoration to avoid overwriting another writer. Reconcile any such conflict with the operator before resuming.

Use the warmrelay operator profile, a private demo accounts file, Python with backend requirements, and installed frontend dependencies with Edge. Run from the repository root in PowerShell. These commands write synthetic data to the deployed service.

```powershell
$credentials = Join-Path $env:LOCALAPPDATA 'WarmRelayPrivate\demo-accounts.json'
python -m scripts.check_demand_live --exclusive-maintenance --credentials-file $credentials
python -m scripts.check_demand_live --exclusive-maintenance --credentials-file $credentials --reverse-race
$env:WARMRELAY_BROWSER_CHANNEL = 'msedge'
python -m scripts.check_demand_live --exclusive-maintenance --credentials-file $credentials --browser
```

Local regression checks separately passed 56 Python tests, seven Playwright tests with fixtures or intercepted requests, SAM lint and build, TypeScript and the production Vite build. See [local commands](backend-intelligence.md#reproduce-locally). Scenario Lab inputs and benchmark methodology were unchanged.
