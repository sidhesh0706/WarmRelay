# WarmRelay API v1

Set `VITE_API_BASE_URL` to the API Gateway URL without `/v1`. For live calls send `Authorization: Bearer <Cognito access token>`. Roles are `COORDINATOR` and `VOLUNTEER`. Every POST sends `Content-Type: application/json` and `Idempotency-Key: <UUID>`. Retry an uncertain write with the same key and body. A successful replay returns the original response and status. Quantities are whole blankets, each offer is for 10, ETAs are minutes, and timestamps are UTC ISO 8601.

## GET /v1/state (200)

Initial coordinator fixture:

```json
{
  "viewer": { "userId": "coord-01", "role": "COORDINATOR" },
  "hubs": [
    { "id": "hub-01", "name": "Campus Collection Point", "available": 10, "reserved": 0 },
    { "id": "hub-02", "name": "Community Collection Point", "available": 6, "reserved": 0 }
  ],
  "shelters": [
    { "id": "shelter-01", "name": "North Night Shelter", "priority": "CRITICAL", "unallocated": 10, "incoming": 0, "delivered": 0, "intakeCutoffAt": "2026-12-19T14:30:00Z" },
    { "id": "shelter-02", "name": "Market Shelter", "priority": "STANDARD", "unallocated": 10, "incoming": 0, "delivered": 0, "intakeCutoffAt": "2026-12-19T15:30:00Z" },
    { "id": "shelter-03", "name": "East Community Shelter", "priority": "HIGH", "unallocated": 10, "incoming": 0, "delivered": 0, "intakeCutoffAt": "2026-12-19T15:00:00Z" }
  ],
  "recommendation": { "hubId": "hub-01", "shelterId": "shelter-01", "quantity": 10, "estimatedMinutes": 18, "reason": "North Night Shelter has the highest urgency among feasible destinations." },
  "comparison": {
    "priorityFirst": { "urgentBlanketsAllocated": 10, "totalBlanketsAllocated": 10, "estimatedMinutes": 18 },
    "firstComeFirstServed": { "urgentBlanketsAllocated": 0, "totalBlanketsAllocated": 10, "estimatedMinutes": 7 }
  },
  "runs": []
}
```

Coordinator sees all scenario hubs, shelters, and runs. `recommendation` is null without a feasible run. An OPEN offer uses planning capacity; the server excludes duplicate pairs from recommendations, and publishing a stale or duplicate pair returns 409. Publish leaves physical inventory unchanged until claim. Volunteers get the same keys, with empty hubs/shelters, null recommendation/comparison, and only claimable OPEN offers plus their own runs. Viewer IDs are derived from the authenticated actor. The comparison uses the same initial fixture for both policies. Market Shelter requested first, and CRITICAL/HIGH count as urgent.

## POST /v1/runs (201)

Coordinator only. Body `{"hubId":"hub-01","shelterId":"shelter-01"}`. Return `409 RECOMMENDATION_STALE` if that pair is no longer the current feasible recommendation. Publication creates an offer; a successful claim reserves the stock and demand.

```json
{
  "run": {
    "id": "run-01", "status": "OPEN", "version": 1,
    "hub": { "id": "hub-01", "name": "Campus Collection Point" },
    "shelter": { "id": "shelter-01", "name": "North Night Shelter" },
    "quantity": 10, "estimatedMinutes": 18, "assigneeUserId": null
  }
}
```

## POST /v1/runs/{runId}/actions (200)

Volunteer only. Body `{"action":"CLAIM","expectedVersion":1}`. Return `{"run": <updated Run>}` with the same shape as above. Increment version once per successful transition. Only the assignee can act on CLAIMED or IN_TRANSIT runs. Cancelled runs retain their assignee.

| Action | Transition | Effects |
| --- | --- | --- |
| `CLAIM` | OPEN to CLAIMED | Hub available -10, reserved +10; shelter unallocated -10, incoming +10; assignee set. |
| `CANCEL` | CLAIMED to CANCELLED | Hub reserved -10, available +10; shelter incoming -10, unallocated +10; refresh recommendation so coordinator can publish replacement. |
| `PICK_UP` | CLAIMED to IN_TRANSIT | Hub reserved -10; shelter incoming unchanged. |
| `DELIVER` | IN_TRANSIT to DELIVERED | Shelter incoming -10, delivered +10. |

A claim on an offer already claimed by another volunteer returns `409 ALREADY_CLAIMED` even with an out-of-date version.

## Errors

`{"error":{"code":"ALREADY_CLAIMED","message":"This run was already claimed."}}`

- 400 INVALID_REQUEST
- 401 UNAUTHENTICATED
- 403 FORBIDDEN
- 404 RUN_NOT_FOUND
- 409 ALREADY_CLAIMED, STALE_VERSION, INVALID_TRANSITION, INSUFFICIENT_STOCK_OR_DEMAND, RECOMMENDATION_STALE, IDEMPOTENCY_KEY_REUSED
- 429 gateway throttling (native gateway response); retry with bounded backoff using the same key and body.
- 500 INTERNAL_ERROR or 503 SERVICE_UNAVAILABLE; retry uncertain mutations using the same operation key and body. Gateway errors may have a native response body or no application error code.
- Network/timeout errors may leave a write outcome uncertain. Retain the exact body and UUID until the outcome is established. New actions use new keys.

For public deployment configuration, Cognito session handling, role visibility, endpoint payloads and complete frontend error/retry guidance, see [frontend handover](frontend-handover.md). Only Cognito access tokens are accepted; ID tokens return 401.

Refresh state after a successful mutation or conflict. Acceptance sequence: publish → two volunteers contend → one succeeds and one gets 409 → winner cancels → 10 available, 0 reserved, 10 unallocated and 0 incoming for the affected hub/shelter → publish replacement → second volunteer claims, picks up and delivers → shelter 0 incoming, 10 delivered.
