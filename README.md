# WarmRelay

**Adaptive winter relief logistics that sends scarce blankets where they are needed most and protects the deliveries already promised.**

Built for AWS × WeMakeDevs Winter Hacks 2026 by Sidhesh Panda and Suyash Kumar.

[**Live application**](https://main.d1ay6pr129wze4.amplifyapp.com/) · [**Guided demo**](https://main.d1ay6pr129wze4.amplifyapp.com/?guide=1) · [**Scenario Lab**](https://main.d1ay6pr129wze4.amplifyapp.com/?lab=1) · [**Verified AWS evidence**](docs/adaptive-demand-verification.md) · [**Demo video**](https://youtu.be/e4bL3H8PRMg)

![WarmRelay landing page with guided demo, Scenario Lab and AWS workspace sign-in](docs/final-preview/entry-desktop.png)

*The deployed landing page. Explore the walkthrough, sandbox, Lab and recorded race outcomes without an account.*

## The problem

Three shelters need 30 blankets. Two collection points have 16 between them. With ten blankets required at one collection point to make a full load, the fictional demonstration has room for just one immediate trip.

Relief coordinators must decide which shelter receives that load, account for intake deadlines and respond if needs change. They also need to prevent two volunteers from committing the same stock.

WarmRelay turns this decision into a feasible dispatch plan and follows the supplies from offer to delivery.

## From shortage to handoff

| Capability | What happens |
| --- | --- |
| Priority allocation | Rank feasible ten-blanket deliveries by shelter urgency, intake deadline and estimated travel. |
| Publish and claim | A coordinator publishes a recommended offer. A volunteer claims the offer subject to available stock, demand and its current version. |
| Adaptive demand | Coordinators revise outstanding need or urgency, recalculate recommendations and withdraw obsolete open offers. |
| Recovery | A cancellation before pickup releases the reservation so the coordinator can publish a replacement. |
| Accountable delivery | Pickup and delivery advance the run state while preserving the inventory totals. |

![Authenticated AWS coordinator dashboard showing the North recommendation and current inventory](docs/final-preview/aws-coordinator.png)

*The AWS-connected coordinator dashboard with fictional inventory. North has the highest urgency among feasible destinations.*

## What if demand changes during a claim?

Suppose North's request has been fulfilled elsewhere at the same moment a volunteer tries to claim its open offer. We raced these operations against the deployed AWS API and observed both commit orders.

| First request to commit | Observed result |
| --- | --- |
| Demand update | HTTP 200. North's open offer was withdrawn, East became the recommendation, and the stale claim returned HTTP 409. All 16 blankets remained available. |
| Volunteer claim | HTTP 200. Ten blankets remained reserved for North, and the incompatible demand update returned HTTP 409. Six blankets remained available. |

![Recorded AWS demand-first outcome showing withdrawn North offer and proposed East route](docs/final-preview/edit-first.png)

*The public evidence panel displays the recorded demand-first trial. Select the claim-first outcome on the [live landing page](https://main.d1ay6pr129wze4.amplifyapp.com/) to compare the two captured results.*

DynamoDB writes the board and operation receipt atomically. Revision checks protect against concurrent changes, and a retry with the same actor-scoped request key and content returns its stored response. Accepted deliveries are protected when shelter demand changes.

[Inspect the live trials and sanitized receipt audit](docs/adaptive-demand-verification.md#live-contention).

## AWS architecture

```mermaid
flowchart TD
    A[Amplify Hosting] --> B[React and TypeScript]
    B -->|Public| G[Guided demo and sandbox / isolated IndexedDB]
    B -->|Public| S[Scenario Lab / offline inputs and summaries]
    B -->|Public| E[Recorded AWS outcomes / static display]
    B -->|Team sign-in| C[Amazon Cognito]
    C -->|Access token| B
    B -->|Authorization header| H[API Gateway HTTP API / JWT authorizer]
    H --> L[Python Lambda / role and request validation]
    L -->|Consistent read| D[(DynamoDB)]
    L -->|Conditional state and receipt transaction| D
    L --> M[CloudWatch logs]
```

- **AWS Amplify Hosting** serves the React and TypeScript application.
- **Amazon Cognito** authenticates coordinators and volunteers. **Amazon API Gateway** validates their access tokens and invokes the API.
- **AWS Lambda** enforces roles, validates requests, calculates allocation plans and manages delivery transitions.
- **Amazon DynamoDB** stores the scenario state and commits inventory changes together with idempotency receipts. **Amazon CloudWatch** records backend logs.

The password-free guided walkthrough and sandbox use isolated browser fixtures. Scenario Lab runs its allocation comparison offline. The public race panel displays previously recorded AWS outcomes. Team-account sign-in opens the authenticated workspace backed by the actual deployed AWS services.

[Architecture and transaction invariants](docs/architecture.md) · [API contract](docs/api-contract.md)

## Measured allocation performance

Across **500 reproducible synthetic scenarios**, priority planning allocated **21.3% more urgent blankets** than first come, first served (FCFS), with **1.5% additional estimated travel**.

| Metric across original seeded cases | Priority first | FCFS |
| --- | ---: | ---: |
| Urgent blankets allocated | **6,100** | 5,030 |
| Total blankets allocated | **7,790** | 7,740 |
| Summed estimated travel | 16,249 min | 16,005 min |

![Scenario Lab showing 500 seeded cases, urgent allocation gains and estimated travel tradeoff](docs/final-preview/benchmark-desktop.png)

*Scenario Lab compares both policies on the same seeded synthetic inputs. The totals represent proposed allocations and summed travel across planned trips.*

Priority allocated more urgent blankets in 105 cases and tied in 395. FCFS used less estimated travel in 72 cases. Incorporating eligible volunteer capacity into the Lab optimizer also saved 147 estimated travel minutes across nine original scenarios compared with optimizing first and truncating the plan, preserving urgent and total allocation in every case.

The evaluation uses seed `20261219`. The 61 accepted Adaption pilot inputs and 366 derived request-order trials are separate evaluations. [Dataset provenance and reproduction steps](docs/scenario-lab.md).

## Engineering verification

| Check | Verified result |
| --- | --- |
| Genuine AWS operations | 19 DynamoDB transaction receipts audited across four synthetic AWS runs. Both demand-edit versus claim outcomes were observed and matched committed state. |
| Delivery lifecycle | Adaptive demand, obsolete and stale claims, idempotent replay, active commitment protection, cancellation, replacement, pickup, delivery and inventory conservation verified through authenticated operations. |
| Regression tests | 56 Python tests and 10 Playwright tests passed. TypeScript, Vite production build and SAM validation and build passed. |
| Hosted frontend | Amplify job 5 succeeded. All 18 hosted build files and the root HTML matched the production build. Desktop and emulated mobile acceptance passed. |

The live tests used fictional demand and stock on API Gateway, Lambda, DynamoDB and Cognito. The automated browser suite also includes local simulations and intercepted requests. [AWS verification](docs/adaptive-demand-verification.md) · [Final release checks and full screenshot gallery](docs/prototype-verification.md#hosted-release-gallery).

## Team and reproducibility

| Teammate | Contributions |
| --- | --- |
| **[Sidhesh Panda](https://github.com/sidhesh0706)** | Backend, allocator, transaction and adaptive demand logic, AWS deployment, seeded evaluation and volunteer-capacity optimizer, live verification. |
| **[Suyash Kumar](https://github.com/suyashkumar102)** | Frontend, coordinator and volunteer boards, guided workflow, Scenario Lab, adaptive activity timeline and recorded race experience. |

Run the benchmark and local tests using the [reproduction instructions](docs/backend-intelligence.md#reproduce-locally), [evaluation methodology](docs/scenario-lab.md) and [frontend setup](frontend/README.md). Public submission information is collected in the [final writeup](docs/final-submission.md).

**AI and credits.** OpenAI ChatGPT assisted planning, OpenAI Codex assisted implementation, review, testing and documentation, and Adaption Invent-a-Dataset generated the separate fictional pilot. [Full team credits, third-party attributions and licenses](docs/credits.md).

**Scope.** This hackathon prototype uses synthetic inventory, requests and route estimates. The live planner models a small fixed-clock network. Volunteer-constrained optimization runs in the offline Lab. Field validation, real route data and larger-network testing remain future work.

Application release `a3fdcdb` · Amplify job 5 · [Release verification](docs/prototype-verification.md)\n
