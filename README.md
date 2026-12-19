# WarmRelay

**Winter relief logistics that prioritizes urgent shelter demand and keeps every delivery accountable when volunteers compete or plans change.**

Built for AWS × WeMakeDevs Winter Hacks 2026 by Sidhesh (backend and AWS) and Suyash (frontend and product experience). Verified technical release `eacc923`, deployed on AWS Amplify.

## Try it in your browser

**[Start the password-free guided walkthrough](https://main.d1ay6pr129wze4.amplifyapp.com/?guide=1)** · [Explore Scenario Lab](https://main.d1ay6pr129wze4.amplifyapp.com/?lab=1) · [Open WarmRelay](https://main.d1ay6pr129wze4.amplifyapp.com/)

Follow a shortage, a contested volunteer claim, cancellation, replacement and delivery. The walkthrough and Scenario Lab use isolated fictional scenarios. Team-account sign-in connects to the genuine AWS environment.

![Hosted WarmRelay Scenario Lab showing the 500-scenario results](docs/final-preview/benchmark-desktop.png)

## The problem

Relief teams face scarce supplies, urgent deadlines and changing volunteer availability. An early request may displace critical demand, while competing claims and cancellations can strand supplies. WarmRelay addresses these challenges in three ways.

- **Prioritize need.** Allocate feasible ten-blanket deliveries by urgency, intake deadline, then estimated travel.
- **Coordinate safely.** Accept only one competing claim, reserve supplies atomically and replay successful requests idempotently.
- **Recover from disruption.** Release reservations on pre-pickup cancellation so the coordinator can publish an eligible replacement.

## Evidence from 500 scenarios

We generated a reproducible synthetic dataset with balanced request arrival orders, five stock levels, five event types and four volunteer-availability bands.

| Original seeded cases | Priority first | First come, first served |
| --- | ---: | ---: |
| Urgent blankets allocated | **6,100** | 5,030 |
| Total blankets allocated | **7,790** | 7,740 |
| Summed estimated travel | 16,249 min | 16,005 min |

Priority allocates **21.3% more urgent blankets** for **1.5% additional estimated travel**. It wins on urgent coverage in 105 cases and ties in 395. FCFS uses less travel in 72 cases. After scripted conditions, urgent allocation is 5,360 vs 4,380.

In Scenario Lab, the volunteer-constrained optimizer selects feasible route subsets within the number of eligible drivers. Compared with optimizing first and truncating the plan, it saves **147 estimated travel minutes** across nine original cases while preserving urgent and total allocation in every case.

A separate Adaption pilot supplied 100 fictional inputs (61 accepted). The 366 request-order trials are six derived permutations of those 61 inputs. [Methodology, tradeoffs and reproducibility](docs/scenario-lab.md).

## AWS architecture

```mermaid
flowchart LR
    Amplify[AWS Amplify Hosting] --> UI[React / TypeScript browser]
    UI -->|Sign in| Cognito[Amazon Cognito]
    UI -->|Access token + request| Gateway[Amazon API Gateway HTTP API]
    Cognito -.->|JWT validation| Gateway
    Gateway --> Lambda[AWS Lambda / Python]
    Lambda -->|Consistent read| Table[(Amazon DynamoDB)]
    Lambda -->|Conditional transaction| Table
    Lambda --> Logs[Amazon CloudWatch]
```

DynamoDB commits state and operation receipts in one conditional transaction. Revision and generation checks protect concurrent writes, and actor-scoped UUIDs enable safe retries. Cognito authenticates users and Lambda enforces roles. The live allocator handles urgency and deadlines. The isolated Lab adds volunteer constraints.

![Hosted guided claim conflict and reservation result](docs/final-preview/guide-claim-race.png)

## Verified engineering

| Evidence | Result |
| --- | --- |
| Genuine AWS claim contention | HTTP 200 and 409, one owner, ten blankets reserved |
| Genuine AWS recovery | Cancel, replace, claim, deliver, all 16 original blankets accounted for |
| Genuine AWS audit | 12 matching transaction receipts across two write fixtures |
| Final release | 48 Python tests, seven Playwright tests, production build passed |
| Optimizer verification | Independent route-mask oracle checked both policies on 2,355 snapshots and derived trials |
| Hosted verification | Amplify job 3 succeeded, all 17 deployed files matched the production build, three Cognito accounts passed |

The guided race uses a local browser fixture. Earlier authenticated integration tests verified actual DynamoDB transactions. Final hosted acceptance confirmed identical shared inventory before and after deployment.

## Repository guide

- [Full benchmark and dataset provenance](docs/scenario-lab.md)
- [Allocation and genuine AWS transaction evidence](docs/backend-intelligence.md) · [Final prototype verification](docs/prototype-verification.md)
- [Hosted screenshot gallery](docs/prototype-verification.md#final-screenshots) · [API contract](docs/api-contract.md)
- [Local frontend setup](frontend/README.md) · [AWS setup and maintenance](docs/frontend-handover.md)

Reproduce the benchmarks locally with Python 3.13 and Node.js 22. See [browser setup](frontend/README.md#browser-tests) before running the frontend suite.

```powershell
python -m pip install -r backend/requirements.txt
python -m scripts.benchmark
python -m scripts.seeded_evaluation
python -m unittest discover -s tests -v
Set-Location frontend
npm ci
npm test
npm run build
```

**Scope.** WarmRelay is a bounded proof of concept with synthetic demand, stock, routes and deadlines. The evidence measures proposed allocations and estimated travel. Field data, larger networks, volunteer locations and multi-stop routes are future work.
