# WarmRelay frontend handover

**Owner:** Suyash (frontend and demo). **Backend owner:** Sidhesh. **Release frozen** at `a3fdcdb`. See [submission steps](submission-checklist.md) before recording.

## 1. Start here

The working backend is deployed. Clone [WarmRelay](https://github.com/sidhesh0706/WarmRelay) and branch from the latest `main`. Suyash's frontend was merged in PR #4 on December 19. See [prototype verification](prototype-verification.md) for the integration and hosting status.

```powershell
git clone https://github.com/sidhesh0706/WarmRelay.git
Set-Location WarmRelay
git switch main
git pull --ff-only origin main
git switch -c feat/frontend-next
```

The original frontend branch is already merged. For further changes, fetch main and create a new feature branch rather than recreating it. Work under `frontend/` using React, TypeScript and Vite. Use Node.js 22 LTS, npm and Git. Run `npm run dev -- --host localhost --port 5173 --strictPort` from the frontend directory after installing dependencies. The backend supports the two exact local origins below. Build with `npm run build` and push your branch for a PR. The existing local fixture mode supports repeatable UI testing; AWS mode uses the live API. AWS CLI, SAM CLI and Docker are optional on your development machine unless you are also authorized to operate the AWS stack.

The canonical API reference is [API v1](api-contract.md). The initial coordinator JSON there was compared field-for-field with the real API (including the six top-level keys). The deployed Lambda modules match the backend in `main` at `0ba4d19`; the subsequent handover commit changes documentation. The frontend is now integrated into main; the prototype verification document records the new build and browser acceptance.

## 2. Public deployment configuration

| Setting | Value |
| --- | --- |
| Region | `ap-south-1` |
| API base URL | `https://3lqr6wquxl.execute-api.ap-south-1.amazonaws.com` |
| Stack | `warmrelay-dev` |
| Cognito user pool | `ap-south-1_cV64Nw8Ht` |
| Cognito public app client | `6rhap7kmvtd9epmteb39mmp8nk` |
| Allowed browser origins | `http://localhost:5173`, `http://127.0.0.1:5173`, `https://main.d1ay6pr129wze4.amplifyapp.com` |
| Public frontend | [Amplify Hosting](https://main.d1ay6pr129wze4.amplifyapp.com) |
| CORS headers | Authorization, Content-Type, Idempotency-Key |
| CORS methods | GET, POST, OPTIONS |

Example public settings for `frontend/.env.local` (Vite exposes these values in the browser bundle):

```dotenv
VITE_API_BASE_URL=https://3lqr6wquxl.execute-api.ap-south-1.amazonaws.com
VITE_AWS_REGION=ap-south-1
VITE_COGNITO_USER_POOL_ID=ap-south-1_cV64Nw8Ht
VITE_COGNITO_USER_POOL_CLIENT_ID=6rhap7kmvtd9epmteb39mmp8nk
```

These four values are public configuration. Keep all actual secrets out of environment files used by Vite. The backend is a SAM stack with API Gateway HTTP API, Python 3.13 Lambda, DynamoDB, Cognito user pool and CloudWatch Logs. No Cognito identity pool or OAuth hosted login domain is needed. API calls use bearer tokens directly.

## 3. Authentication and demo users

| Username | Cognito group | Purpose |
| --- | --- | --- |
| `coord-01` | COORDINATOR | View all inventory and runs, publish offers |
| `vol-01` | VOLUNTEER | Claim and update eligible runs |
| `vol-02` | VOLUNTEER | Independent volunteer contention and recovery |

All three accounts already exist with permanent passwords. Sidhesh has their private JSON file outside the repository. Ask him to share just these demo credentials through a secure private channel (prefer a password manager's one-time share). Enter or paste passwords into the sign-in form privately. Do not share AWS root/IAM credentials, CLI login files, GitHub tokens, Cognito access/ID/refresh tokens, or signed deployment upload URLs. Do not hardcode demo passwords, prefill them, put them in source or `VITE_*` variables, log them, or show them in the recording. The public repository and video must contain no credentials.

### Recommended browser sign-in

Use the AWS Amplify JavaScript Auth library v6 with the existing user pool. Install the client library in your frontend with `npm install aws-amplify`. Configure Auth.Cognito with `userPoolId`, `userPoolClientId`, and username login (`loginWith: { username: true }`). Initialize once at startup. Call `signIn({ username, password, options: { authFlowType: 'USER_SRP_AUTH' } })` and check the returned `isSignedIn` and `nextStep`. The precreated users should complete sign-in without a challenge; handle any challenge or authentication failure explicitly.

The pool also enables `USER_PASSWORD_AUTH` (which was used by the genuine live AWS integration suite) and refresh-token auth. If using Amplify's alternative password flow, choose `authFlowType: 'USER_PASSWORD_AUTH'`. There is no client secret. Username credentials go only to Cognito's regional TLS endpoint via the SDK. See [Connect an existing user pool](https://docs.amplify.aws/react/frontend/connect-to-existing-resources/), [sign-in](https://docs.amplify.aws/react/frontend/auth/sign-in/) and [session management](https://docs.amplify.aws/react/frontend/auth/manage-user-sessions/).

For authenticated requests use `fetchAuthSession()`, obtain `tokens.accessToken.toString()` and send it as `Authorization: Bearer <access token>`. The Cognito ID token returns 401 even though it is signed. Access and ID token lifetime is 60 minutes, refresh token lifetime is 1 day. Amplify can refresh expired tokens while a valid session exists. If invalid or expired authentication cannot be refreshed, clear the UI session and ask the user to sign in again. Call `signOut()` on logout. Use the server-provided `viewer.role` to choose the interface. Role checks are always enforced server-side.

Use three separate browser profiles or different browsers for the demo. If all profiles share the same storage area on one origin, signing in to another account may overwrite the prior Amplify session. Separate browser profiles avoid that issue. Prefer memory or session-scoped token storage when feasible and never inspect or print tokens in the UI.

### Admin-only maintenance

The Cognito pool disables public signup and self-service account recovery. An authorized AWS operator can create/repair the three demo users using the existing setup script with a private credentials file outside the repository. This uses the existing stack and validates that the file belongs to it. Running without the reset flag can set passwords from the file, so coordinate with any active testers.

```powershell
# Run on the AWS operator's machine, from the repo root.
python -m pip install -r backend/requirements.txt
python -m scripts.setup_demo --profile warmrelay --region ap-south-1 --stack warmrelay-dev --credentials-file "C:\path\to\private\demo-accounts.json"
```

For a fresh demonstration, the operator may run that command with `--reset` after everyone stops sending requests. This resets fictional inventory and runs, rotates the scenario generation, and preserves existing Cognito passwords and receipts. Refresh all browser sessions and discard any pending request from before reset. Do not grant frontend access to DynamoDB, IAM or reset operations. There is no public reset endpoint. Frontend integration itself needs only demo user passwords and public configuration.

## 4. API contract and client behavior

The API is served at the base URL with paths beginning `/v1`. JSON response types:

| Object | Fields and types |
| --- | --- |
| Viewer | `userId: string`, `role: COORDINATOR \| VOLUNTEER` |
| Hub | `id, name: string`, `available, reserved: integer` |
| Shelter | `id, name: string`, `priority: CRITICAL \| HIGH \| STANDARD`, `unallocated, incoming, delivered: integer`, `intakeCutoffAt: UTC ISO-8601 string` |
| Recommendation | `hubId, shelterId, reason: string`, `quantity, estimatedMinutes: integer` |
| Metrics | `urgentBlanketsAllocated, totalBlanketsAllocated, estimatedMinutes: integer` |
| Run | `id: string`, `status: OPEN \| CLAIMED \| IN_TRANSIT \| CANCELLED \| DELIVERED`, `version, quantity, estimatedMinutes: integer`, `hub: {id, name}`, `shelter: {id, name}`, `assigneeUserId: string \| null` |

The application uses fixed ten-blanket offers, integer quantities, ETA in minutes, UTC dates, and opaque run IDs. Display dates in local time as desired. JSON response property names are case sensitive.

### GET /v1/state

Both roles. No body or idempotency key. Return HTTP 200 with:

```json
{
  "viewer": { "userId": "coord-01", "role": "COORDINATOR" },
  "hubs": [
    {"id":"hub-01","name":"Campus Collection Point","available":10,"reserved":0},
    {"id":"hub-02","name":"Community Collection Point","available":6,"reserved":0}
  ],
  "shelters": [
    {"id":"shelter-01","name":"North Night Shelter","priority":"CRITICAL","unallocated":10,"incoming":0,"delivered":0,"intakeCutoffAt":"2026-12-19T14:30:00Z"},
    {"id":"shelter-02","name":"Market Shelter","priority":"STANDARD","unallocated":10,"incoming":0,"delivered":0,"intakeCutoffAt":"2026-12-19T15:30:00Z"},
    {"id":"shelter-03","name":"East Community Shelter","priority":"HIGH","unallocated":10,"incoming":0,"delivered":0,"intakeCutoffAt":"2026-12-19T15:00:00Z"}
  ],
  "recommendation": {"hubId":"hub-01","shelterId":"shelter-01","quantity":10,"estimatedMinutes":18,"reason":"North Night Shelter has the highest urgency among feasible destinations."},
  "comparison": {
    "priorityFirst": {"urgentBlanketsAllocated":10,"totalBlanketsAllocated":10,"estimatedMinutes":18},
    "firstComeFirstServed": {"urgentBlanketsAllocated":0,"totalBlanketsAllocated":10,"estimatedMinutes":7}
  },
  "runs": []
}
```

Coordinator sees all hubs, shelters and run history. Recommendation is nullable and comparison always uses the initial fixture. Volunteers see this same envelope with `hubs: []`, `shelters: []`, `recommendation: null`, `comparison: null`, and only claimable OPEN offers plus their own assigned runs (including completed and cancelled history).

### POST /v1/shelters/{shelterId}/demand

The coordinator can edit outstanding blankets and urgency under Inventory & shelter demand. Include incoming quantities and exclude delivered blankets. Use the [versioned request contract](api-contract.md#post-v1sheltersshelteriddemand-200) and refresh the board after a save or conflict. See [hosted verification](adaptive-demand-verification.md).

### POST /v1/runs

Coordinator only. Required headers are Authorization, Content-Type: application/json and Idempotency-Key: a UUID. The body contains exactly the currently recommended pair.

```json
{"hubId":"hub-01","shelterId":"shelter-01"}
```

HTTP 201 response (actual IDs are generated by the server):

```json
{
  "run": {
    "id": "run-example",
    "status": "OPEN",
    "version": 1,
    "hub": {"id":"hub-01","name":"Campus Collection Point"},
    "shelter": {"id":"shelter-01","name":"North Night Shelter"},
    "quantity": 10,
    "estimatedMinutes": 18,
    "assigneeUserId": null
  }
}
```

Only the current recommended pair can be published. An OPEN offer consumes planning capacity, and publication leaves physical inventory unchanged. If there is no recommendation, hide or disable Publish. The server rejects a duplicate or stale recommendation with HTTP 409. Two independent offers may coexist when capacity allows.

### POST /v1/runs/{runId}/actions

Volunteer only. Same three headers as publishing. Supply exactly the action and current version. For example, claim a newly published offer:

```json
{"action":"CLAIM","expectedVersion":1}
```

HTTP 200 response is `{"run": <updated Run>}` with the same fields as above. Successful transitions increment the version by one. After the example claim, status is CLAIMED, version 2, and assigneeUserId is the signed-in winner.

| Action | Required status | Result | Inventory effect |
| --- | --- | --- | --- |
| CLAIM | OPEN | CLAIMED | Hub available -10, reserved +10; shelter unallocated -10, incoming +10 |
| CANCEL | CLAIMED (owner only) | CANCELLED | Hub reserved -10, available +10; shelter incoming -10, unallocated +10 |
| PICK_UP | CLAIMED (owner only) | IN_TRANSIT | Hub reserved -10; shelter still incoming |
| DELIVER | IN_TRANSIT (owner only) | DELIVERED | Shelter incoming -10, delivered +10 |

Cancelled runs retain the historical assignee. No actions are allowed after delivery or cancellation. Cancellation after pickup is invalid.

### Errors and retries

Application errors use this envelope, with a machine-readable code and human-readable message:

```json
{"error":{"code":"ALREADY_CLAIMED","message":"This run was already claimed."}}
```

| HTTP | Code | UI handling |
| --- | --- | --- |
| 400 | INVALID_REQUEST | Correct the JSON, UUID, action or version. |
| 401 | UNAUTHENTICATED | Refresh session or sign in again. |
| 403 | FORBIDDEN | Insufficient role or wrong assignee. Refresh state and disable the action. |
| 404 | RUN_NOT_FOUND | Run no longer exists. Refresh the board. |
| 409 | ALREADY_CLAIMED | Another volunteer won the claim. Show conflict feedback and refresh. |
| 409 | RECOMMENDATION_STALE | Offer or recommendation changed. Refresh. |
| 409 | STALE_VERSION | Run or scenario changed. Refresh. |
| 409 | INVALID_TRANSITION | Action unavailable in current status. Refresh. |
| 409 | INSUFFICIENT_STOCK_OR_DEMAND | Stock or unmet demand changed. Refresh. |
| 409 | IDEMPOTENCY_KEY_REUSED | Key belongs to different input. Treat as a client logic problem. |
| 429 | Gateway throttling | Back off with jitter; keep the same key/body for retries. |
| 503 | SERVICE_UNAVAILABLE | Retry uncertain writes with the same operation key/body. |
| 500 | INTERNAL_ERROR | Same-key retry with bounded backoff; surface failure if it persists. |

API Gateway may instead return native JSON (such as a message property) or a non-JSON error. Network and CORS errors may have no readable HTTP status. Handle these safely. The gateway currently limits traffic to 5 requests/sec with a burst of 10. Poll every 2–3 seconds while visible, with per-tab requests staggered, or offer a Refresh button. Pause polling while hidden. Use the response status and error code when present.

Generate a fresh `crypto.randomUUID()` for each logical POST. Retain that UUID and the exact original body until its outcome is known; retries after timeouts, 429 or 5xx use that same pair. Successful replays return the original response even if the run has since advanced. Refresh GET after every successful write or conflict. After a definitive error, a newly chosen action against freshly loaded state gets a new key. Never change expectedVersion or other request fields while reusing a key. Avoid duplicate button submissions and keep the current status and version from the server. Do not optimistically decrement stock or grant ownership before the API confirms it.

## 5. Frontend scope and acceptance

Prioritize these screens and interactions:

1. **Sign-in** — username/password, loading and errors, verified role, logout.
2. **Coordinator** — available/reserved stock, shelter urgency/demand, recommendation and reason, publish, comparison cards, run timeline/status and manual refresh. Distinguish the fixed baseline metrics from current inventory.
3. **Volunteer** — eligible open offers, claim with loading state, claimed run actions, clear conflict toast, pickup and delivery, cancel before pickup.
4. **Mobile layout** — readable cards, visible action buttons, accessible feedback and responsive layout. At minimum test desktop and mobile viewport.
5. **Integration** — use a single API adapter and shared types, preserve response shapes, and resolve contract mismatches with Sidhesh before altering the backend.

### Full end-to-end demonstration

Start from a reset, clean state. Use three separate browser sessions, sign in as coordinator, volunteer 1 and volunteer 2. Screen-record after authentication so passwords and tokens stay off-camera.

| Step | Action | Expected observation |
| --- | --- | --- |
| 1 | Coordinator opens dashboard | 16 blankets available across hubs, North critical, 10 recommended from campus, ETA 18 minutes; FCFS 0 urgent vs priority 10 urgent. |
| 2 | Publish recommended offer | One OPEN run, version 1; hub available stays 10, reserved stays 0; recommendation null. |
| 3 | Both volunteers load same offer and press Claim near simultaneously | Exactly one HTTP 200 with CLAIMED version 2, the other HTTP 409 ALREADY_CLAIMED. If the second browser refreshes first, the offer may simply vanish; hold both loaded views until you click for the conflict demonstration. |
| 4 | Coordinator refreshes | Campus available 0/reserved 10, North unallocated 0/incoming 10, correct owner. |
| 5 | Winning volunteer cancels | CANCELLED version 3, Campus available 10/reserved 0, North unallocated 10/incoming 0, recommendation returns. |
| 6 | Coordinator publishes replacement | New run ID, OPEN version 1. Historical cancelled run remains visible. |
| 7 | Other volunteer claims, picks up, delivers | CLAIMED v2 → IN_TRANSIT v3 → DELIVERED v4. |
| 8 | Coordinator refreshes | North delivered 10/incoming 0, 6 available remain at Community hub, no additional feasible 10-blanket recommendation, 16 conserved. |

For another complete run, including the final recorded demonstration, arrange an operator reset beforehand. There is enough inventory for one full delivery per generation. If the operator is unavailable, use mocks for iterative UI work and reserve the clean live generation for one planned acceptance sequence. Avoid running live mutation scripts while another tester is using the demo. The UI can continue development locally even if AWS operator access or hosting is pending.

## 6. Benchmarks and verification evidence

The dashboard comparison for the default fixture is priority 10 urgent / 10 total / 18 travel minutes and FCFS 0 urgent / 10 total / 7 travel minutes. The allocator considered stock, demand, urgency, cutoff and route constraints. Allocations are proposed, not guaranteed deliveries. Across 12 selected synthetic fixtures:

| Metric | Priority | FCFS |
| --- | ---: | ---: |
| Urgent blankets allocated | 130 | 70 |
| All blankets allocated | 170 | 170 |
| Sum of estimated travel minutes | 220 | 144 |

That is 60 more urgent blankets (85.7% relative increase), and 76 additional travel minutes. The benchmark is reproducible with `python -m scripts.benchmark` and is not a real-world impact measure. The comparison card should use the API's fixed baseline (10 versus 0), with the larger benchmark clearly labeled as offline synthetic evaluation.

**Local evidence:** 36 automated tests passed and exhaustive planner cross-checks covered 256 road/stock combinations. Nine transaction tests repeated 100 times (900 local simulated executions). SAM lint/build passed.

**Live AWS evidence:** The Dec 17 deployment was tested with three actual Cognito sign-ins. Two concurrent publications gave 201/409 and two competing claims gave 200/409. Same-key replay was identical, and cancellation/restoration/replacement delivery conserved 16 blankets. A two-hub constrained-route fixture produced two independent successful concurrent claims and a 200/409 cancel/pickup race conserving 20 blankets. The stale-ETA fixture rejected a claim without mutation. Actual DynamoDB held 12 matching committed receipts across the two writing fixtures; CloudWatch corroborated conflicts. The live integration runner ended with a clean demo, revision 0. These genuine HTTP concurrency outcomes do not prove the invocations read the same revision; controlled interleaving and fault injection were the local tests.

See [full technical audit](backend-intelligence.md) and [live acceptance script](../scripts/check_intelligence_live.py). To run the local suite, install `backend/requirements.txt` using Python 3.13, then `python -m unittest discover -s tests -v`. The live script requires an authorized AWS operator and the private credentials file. It installs controlled fixtures and resets the demo afterward.

## 7. Amplify Hosting

First verify local integration at http://localhost:5173 and finish the frontend PR. AWS hosting is a separate step operated by Sidhesh or another legitimately authorized AWS user. AWS CLI access is unnecessary for local UI work. No AWS management credentials need to be shared with Suyash.

Recommended approach for the deadline is static Vite output in **AWS Amplify Hosting**, using a manual deployment (no new Auth or Data backend).

1. Set the four public Vite variables before building. Run `npm ci` if the lockfile exists, then `npm run build`. Test the output locally with `npm run preview -- --port 5173 --strictPort` (stop the dev server first).
2. Archive the **contents** of `frontend/dist` so `index.html` is at the ZIP root. In PowerShell from `frontend/`: `Compress-Archive -Path .\dist\* -DestinationPath .\warmrelay-frontend.zip -Force`. Keep the archive out of Git. Upload it from the Amplify Hosting console using Deploy without Git/drag-and-drop. Name the app WarmRelay, choose a production branch, and wait for a successful deployment. See [manual Amplify Hosting deployment](https://docs.aws.amazon.com/amplify/hosting/userguide/manual-deploys.html).
3. Copy the actual HTTPS origin (scheme and hostname only, no trailing path). If using client-side history routes, configure an HTTP 200 rewrite to `/index.html` for application routes, with static assets excluded. Alternatively use hash-based routing. See [SPA rewrites](https://docs.aws.amazon.com/amplify/hosting/userguide/redirect-rewrite-examples.html).
4. An authorized AWS operator must allow the exact Amplify HTTPS origin in the existing stack's `FrontendOrigins` parameter, while retaining the local origins. From the project root on the operator's machine:

```powershell
# Replace the example hostname with the real Amplify deployment origin.
$frontendOrigin = "https://main.EXAMPLE.amplifyapp.com"
$allowedOrigins = "http://localhost:5173,http://127.0.0.1:5173,$frontendOrigin"
sam validate --lint --region ap-south-1 --profile warmrelay
sam build
sam deploy --stack-name warmrelay-dev --region ap-south-1 --profile warmrelay --resolve-s3 --capabilities CAPABILITY_IAM --parameter-overrides "FrontendOrigins=$allowedOrigins"
```

5. After CloudFormation reaches UPDATE_COMPLETE, test hosted sign-in, GET, Publish and volunteer actions using the actual browser origin, then confirm the public site renders at a mobile viewport. An HTTP API preflight must allow the hosted origin, Authorization, Content-Type and Idempotency-Key. If a hosted API call fails but localhost succeeds, check the exact origin and stack configuration first. Do not change to a wildcard CORS policy.

Amplify Hosting is now provisioned, and the exact public origin is allowed by the API. See the [hosted verification record](prototype-verification.md#public-aws-amplify-deployment). Use the same app and branch for future deployments. Coordinate a demo reset before recording.

## 8. Release checklist and limitations

- [x] Repository access and frontend development completed.
- [x] Complete coordinator and volunteer UI, authentication, API adapter and mobile checks.
- [x] Check the full browser acceptance workflow against the existing backend.
- [x] Push `feat/frontend`, open a PR and merge when reviewed.
- [x] Build and verify static hosting archive.
- [x] Host with Amplify, update CORS, verify deployed browser flow.
- [x] Restore fresh demo state for recording.
- [ ] Record a public/unlisted YouTube video under three minutes showing priority, conflict, cancellation and recovery, with no passwords/tokens visible.
- [ ] Prepare short write-up and architecture diagram, verify public repository and submission links signed out. Submit by the team deadline.
- [ ] Document any UI or live-test issue encountered and resolve before feature freeze.

The current model is a fixed fictional scenario with a supplied travel matrix and clock. There is no API for editing stock, deadlines, routes or resetting the scenario, no auto-dispatch or GPS routing, and no real-time push. Cancellation recovery recommends a replacement for coordinator publication; it does not automatically assign one. An externally changed route ETA may render an old OPEN offer unclaimable until an operator resets the fixture. DynamoDB writes use one bounded aggregate (hot item and 400 KB item limit), and receipt history persists across resets. These are deliberate prototype limits. AWS API throttling and expiring Cognito sessions are expected. There is no backend blocker for local frontend integration once demo passwords are received privately.

### Security and deployment handoff verification

December 17, 2026: Git secret scan covered all six then-reachable commits and 31 unique tracked blobs, searching credential-like patterns, private keys, JWTs, AWS account identifiers, GitHub tokens, signed URLs and the actual three demo password values without printing them. No matches were found. The public pool/client IDs and endpoint URL are intentional. Repeat the scan after frontend work and before making the repo public. Never rely solely on a pattern scan to prove absolute absence of secrets.

AWS reported `UPDATE_COMPLETE`. The deployed Lambda package was downloaded in memory, its SHA-256 matched the AWS-reported digest, all four tracked application modules matched main, and its pinned boto3 package was verified. Cognito advertised password, SRP and refresh-token auth, and the app client had no secret. The original local CORS origins, demo state and account configuration were verified.
