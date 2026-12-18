# Integrated prototype verification

## GitHub integration

On December 19, 2026 (IST), PR #4 merged the tested frontend into main at commit `4b7da2b06c37dfe45733f3cad6552362ed715e72`. PR #1 previously merged the backend. PR #2 was closed in favor of the later frontend PR; PR #3 merged Suyash's forked frontend into the upstream feat/frontend branch. PR #4 integrated that branch into main. No backend application code changed in the frontend PR.

## Independent verification

- Backend unittest suite: 36 passed.
- Frontend TypeScript and production Vite build: passed using the actual public Cognito/API configuration.
- Playwright: all three tests passed using Edge, covering fixture contention and recovery, intercepted Cognito/API requests, retry handling, responsive UI and accessibility.
- Git history scan before the final merge covered 10 reachable commits and 73 unique blobs, including comparisons against the actual demo passwords. No credential matches were found.

## Genuine AWS browser acceptance

The production build was served at the allowed localhost:5173 origin. Three independent Edge browser contexts signed in to the real Cognito pool via SRP with the existing demo accounts. The coordinator rendered at desktop width, volunteers at mobile width. Role-specific GET requests returned HTTP 200 with no page errors.

The actual browser interaction sequence used the deployed AWS API Gateway, Lambda and DynamoDB:

| Operation | Observed result |
| --- | --- |
| Publish | HTTP 201, one OPEN offer, Campus 10 available / 0 reserved |
| Two volunteers claim concurrently | HTTP 200 and 409, one winner and visible claim-conflict feedback, 10 reserved and 10 incoming |
| Winner cancels | HTTP 200, restored 10 available and 10 unallocated, replacement recommendation visible |
| Coordinator publishes replacement | HTTP 201, new OPEN offer |
| Other volunteer claims, picks up and delivers | Three HTTP 200 responses, delivered version 4 |
| Final conservation | North delivered 10, incoming 0, Community available 6, no eligible recommendation |

Observed POST sequence: 201, 200, 409, 200, 201, 200, 200, 200. These were actual browser HTTP responses; the three local Playwright tests use fixtures or intercepted network requests. The earlier backend integration audit separately verified actual DynamoDB receipts and transaction consistency.

The AWS operator profile session was expired during this run. The synthetic demo was left in the completed delivery state and must be reset by an authorized operator before the next recording/test. See the [reset instructions](frontend-handover.md#admin-only-maintenance). No real inventory or user data was used.

## Hosting readiness

A static Vite build archive was prepared and checked against all ten output files, with index.html at the ZIP root, the real public API URL present and none of the actual demo passwords included. The operator-local artifact is named warmrelay-frontend-4b7da2b.zip. SHA-256:

```
8b8f2169220bf80ef75168b3c8d46f1b8875cbcc3610b3e2ba5434c6f5ae2717
```

Amplify Hosting and exact hosted-origin API Gateway CORS configuration remain pending until AWS operator login is restored. Follow [Amplify hosting](frontend-handover.md#7-amplify-hosting). Verify the hosted application, reset the synthetic state and record the final demo after deployment.
