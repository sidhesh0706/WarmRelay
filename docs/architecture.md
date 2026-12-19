# WarmRelay architecture

The application at `a3fdcdb` runs on Amplify main. PR #10 changed the browser client. The API deployed with PR #9 remains in place in ap-south-1.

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

## One change, one commitment

1. The coordinator reads `GET /v1/state`. Publishing the recommended pair creates an OPEN offer. It consumes planning capacity. Physical stock moves only on claim.
2. `POST /v1/shelters/{shelterId}/demand` accepts an absolute outstanding count, priority and expected shelter version. Outstanding includes incoming blankets and excludes deliveries already completed. A total below incoming fails. The server recalculates the plan using available stock and unallocated need, retains matching offers and withdraws obsolete ones. Retained offers for the edited shelter receive a new version.
3. Lambda writes the state and an operation receipt in one DynamoDB transaction. A generation or revision conflict forces revalidation or rejection. An actor-scoped UUID with the same request fingerprint returns the saved result. A different payload using that key conflicts. See the [API contract](api-contract.md).
4. If the claim wins, the next edit must preserve the reservation. If an edit withdraws the offer first, the stale claim fails. Cancellation before pickup reverses the reservation. Delivery advances the shelter version so an older form cannot restore fulfilled demand.

At every stage, **available + reserved + in transit + delivered = initial supply**. Incoming is a destination view of reserved and in-transit blankets. Counting it again would double-count stock.

## What the interface knows

The comparison uses the coordinator's displayed board and the response to the edit. The left side can be an open offer or a proposal. The right side is the next recommendation, which may be empty even with a trip in progress. A manual replay marks the original view unavailable. The board refreshes because a receipt can predate other changes.

The last 30 observations are kept in memory for the current view. Snapshot differences can skip intermediate events, and the times belong to the browser. An offer disappearing from a volunteer's view supplies no proof of who claimed it. Identity or role changes clear the displayed history. The [recorded race panel](adaptive-demand-verification.md#live-contention) is static and makes no API calls when toggled.

## Boundaries

The live planner handles a small, fixed-clock synthetic network with ten-blanket trips. Only the offline Lab models eligible volunteer capacity during route selection. The single state item, retained withdrawn IDs and generation-scoped receipts suit this bounded demo. A field rollout would require retention policies, larger-scale contention testing, real routes and shelter validation. See [benchmark methodology](scenario-lab.md).
