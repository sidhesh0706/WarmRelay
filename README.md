# WarmRelay

**Three shelters need 30 blankets. Two collection points have 16. Only one can send a full load tonight.**

[**Try the guided demo**](https://main.d1ay6pr129wze4.amplifyapp.com/?guide=1) · [Compare two recorded AWS races](https://main.d1ay6pr129wze4.amplifyapp.com/) · [Explore Scenario Lab](https://main.d1ay6pr129wze4.amplifyapp.com/?lab=1)

WarmRelay helps winter relief coordinators decide where the next ten blankets should go. It ranks feasible trips by urgency, intake deadline and travel time. A volunteer can claim a trip once. If they cancel before pickup, the stock becomes available for a replacement.

## What if a shelter calls back just as a volunteer claims the offer?

North no longer needs its ten blankets. On the [home page](https://main.d1ay6pr129wze4.amplifyapp.com/), choose **What if demand changes mid-claim?** to inspect both outcomes recorded against AWS.

| First request to commit | What happens next |
| --- | --- |
| Coordinator edits demand | North's open offer is withdrawn. A stale claim gets HTTP 409. East becomes the next recommendation. |
| Volunteer claims the offer | Ten blankets stay reserved for North. The incompatible edit gets HTTP 409. Six remain available. |

![Recorded AWS demand-first trial showing North withdrawn and East proposed](docs/final-preview/edit-first.png)

Cognito authenticates each role. API Gateway sends requests to Lambda. DynamoDB commits the updated board and retry receipt together. We verified **19 receipts across four synthetic AWS test runs**, including both races. [See the sanitized evidence](docs/adaptive-demand-verification.md).

The guided demo and Lab run locally in your browser without a password. The public race panel shows recorded outcomes. The [coordinator editor](docs/final-preview/editor-desktop.png) and volunteer boards connect to AWS using team accounts.

## How much does priority change?

Across **500 seeded synthetic scenarios**, priority planning allocated **1,070 more blankets to critical or high-priority shelters** than first come, first served. That is **21.3% more urgent blankets** for **1.5% more estimated travel**. These are proposed allocations.

![Scenario Lab showing totals, per-case outcomes and the travel tradeoff](docs/final-preview/benchmark-desktop.png)

Urgent allocation improved in 105 cases and tied in 395. FCFS used less travel in 72. In the Lab, planning within volunteer capacity saved 147 estimated minutes over cutting a plan short, with the same urgent and total allocations. The 61 accepted Adaption inputs and 366 derived order trials are separate from the 500. [Methods and reproduction](docs/scenario-lab.md).

## Inspect the build

- [Architecture](docs/architecture.md) · [API contract](docs/api-contract.md) · [Backend and test commands](docs/backend-intelligence.md#reproduce-locally) · [Frontend setup](frontend/README.md)
- [Release verification and screenshots](docs/prototype-verification.md) · [Demo script and writeup](docs/submission-narrative.md) · [Credits and AI disclosure](docs/credits.md)

Built for AWS × WeMakeDevs Winter Hacks 2026 by **Sidhesh** (allocation, transactions, AWS and verification) and **Suyash** (dispatch interface, walkthrough, Scenario Lab and activity timeline). Verified application `a3fdcdb` · Amplify job 5 · 56 Python and 10 Playwright tests passed.
