# WarmRelay

Winter relief coordination for collection points, shelters, and volunteer deliveries.

The prototype focuses on priority-based allocation, atomic AWS DynamoDB claims, and cancellation recovery for a synthetic ten-blanket shipment.

- Sidhesh owns the Python backend, AWS infrastructure, and integration tests.
- Suyash owns `frontend/`, the browser flow, and the demo recording.
- Both work from the [API contract](docs/api-contract.md) and [frontend handover](docs/frontend-handover.md).

AWS × WeMakeDevs Winter Hacks, December 17–20, 2026. Implementation started on December 17.

## Integrated prototype

**Live demo:** [WarmRelay on AWS Amplify](https://main.d1ay6pr129wze4.amplifyapp.com). The frontend and backend are merged to main and the hosted AWS workflow is verified. See [prototype verification](docs/prototype-verification.md) for the local and genuine live browser results, including the final clean demo state. Try the [password-free guided judge walkthrough](https://main.d1ay6pr129wze4.amplifyapp.com/?guide=1) or the [offline Scenario Lab](https://main.d1ay6pr129wze4.amplifyapp.com/?lab=1). Both are isolated from shared AWS inventory. The guided walkthrough is the primary entry action. Scenario Lab opens on the 500-scenario evaluation, and the [final hosted screenshots](docs/prototype-verification.md#final-screenshots) show the judge and team-account experiences.

**Offline evaluation.** In [500 seeded fictional scenarios](docs/scenario-lab.md#seeded-evaluation), priority proposed 6,100 urgent blankets versus 5,030 for FCFS, with 244 more summed travel minutes. Planning with volunteer limits saved 147 minutes versus truncating priority plans. The live AWS allocator and v1 API are unchanged.

## Backend design

```mermaid
flowchart LR
    Browser[Coordinator and volunteer browser] -->|Sign in| Cognito[Cognito user pool]
    Browser -->|JWT + request| Gateway[API Gateway HTTP API]
    Gateway --> Lambda[Python Lambda]
    Lambda -->|Consistent read| Table[(DynamoDB)]
    Lambda -->|Atomic state and receipt transaction| Table
    Lambda --> Logs[CloudWatch Logs]
```

The allocator plans a batch of ten-blanket offers across both hubs. It maximizes coverage in urgency and deadline order, then minimizes total travel. It can send a more distant hub to North when the nearer hub is the only one that can reach East in time. The coordinator receives the first choice through the existing API. The [allocation benchmark and transaction audit](docs/backend-intelligence.md) explain the tradeoffs, test cases, and limits.

The small scenario's inventory, demand, and runs form a single strongly consistent DynamoDB snapshot. Each mutation compares the snapshot revision and atomically writes the new snapshot plus an immutable operation receipt. Competing requests that lose the transaction re-read and re-evaluate the current snapshot. A receipt binds an operation key to its actor, request fingerprint, response, and revision. Real-time state is authoritative in DynamoDB. This aggregate is intentionally bounded to the demo, and a larger deployment would partition inventory and runs across independently contended records.

## Local development and deployment

Requirements: Python 3.13, AWS CLI v2, SAM CLI, and an AWS profile with permissions to deploy the stack. The Lambda is a ZIP package, so Docker is optional for the build.

```powershell
python -m pip install -r backend/requirements.txt
python -m unittest discover -s tests -v
python -m scripts.benchmark
sam validate --lint --region ap-south-1 --profile warmrelay
sam build
sam deploy --stack-name warmrelay-dev --region ap-south-1 --profile warmrelay --resolve-s3 --capabilities CAPABILITY_IAM
```

Seed the synthetic state and create the three private Cognito demo accounts. Specify a credentials file outside the repository, in the operator's private user directory. The script prints the public API and Cognito app settings, while passwords stay in the local file.

```powershell
python -m scripts.setup_demo --credentials-file "$env:USERPROFILE\WarmRelay-private\demo-accounts.json"
python -m scripts.check_live --credentials-file "$env:USERPROFILE\WarmRelay-private\demo-accounts.json"
```

The live check needs a freshly seeded scenario and uses three real Cognito sign-ins, a two-thread HTTP claim race, a replay, authorization failures, cancellation, and replacement delivery. Coordinate with any active demo users before resetting the scenario with `scripts.setup_demo --reset`. Reset rotates the scenario generation so old operation receipts cannot affect the fresh demo. User registration is administrator-only.

For local browser integration use `http://localhost:5173` or `http://127.0.0.1:5173`; set the API base URL and Cognito public app settings in the frontend. Add the deployed frontend origin to the stack's `FrontendOrigins` parameter when hosting is ready.

## Backend verification

PR #1 allocation and concurrency improvements were deployed and verified on AWS on December 17. The authenticated suite observed duplicate publication and volunteer claim conflicts, concurrent idempotent replay, cancellation/pickup contention, two-hub deadline-aware allocation, stale-ETA rejection, and 12 matching DynamoDB receipts across the two write fixtures. The demo was restored to its initial state. See the [live AWS verification record and reproducible runner](docs/backend-intelligence.md#pr-1-review-and-live-aws-verification). The 900 repeated local transaction tests used a synchronized test double.

### Original deployment verification

The first live test ran on December 17 against the `warmrelay-dev` stack in Mumbai. This is synthetic demonstration data, with all counts below observed from the deployed API or the initial fixture.

| Scenario | Observed result |
| --- | --- |
| Priority policy vs first-come-first-served | 10 vs 0 urgent blankets allocated; each allocated 10 total. Estimated travel was 18 vs 7 minutes. |
| Concurrent claim | One HTTP 200 and one HTTP 409 `ALREADY_CLAIMED`; exactly 10 reserved. |
| Replay, reused key, stale version, non-owner | The original successful result replayed; the three invalid writes were rejected. |
| Cancellation | Hub 10 available, 0 reserved; original shelter 10 unallocated, 0 incoming. |
| Replacement | Second volunteer delivered 10 blankets; 0 incoming remained and all 16 original blankets were accounted for. |
| AWS evidence | Seven committed DynamoDB receipts (two publications, two claims, cancellation, pickup, delivery) and a CloudWatch `ALREADY_CLAIMED` event. |

The demo state was reset after this initial verification. The immutable operation receipts remain available as evidence. Frontend browser integration and the final recording are separate milestones.
