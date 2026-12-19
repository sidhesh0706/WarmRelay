# WarmRelay · submission and recording narrative

Verified release `eacc9235004cc6083d412f7191fd7e68d51c8899` · Amplify deployment job 3.

## The story

On a cold night, a shelter needs ten blankets urgently. There are sixteen blankets across two collection centres, but only one centre can supply a full load. A standard-priority shelter requested supplies first. Two volunteers then try to claim the same urgent delivery, and the winner cancels before collection.

The film follows that delivery as WarmRelay allocates, coordinates and recovers. It then asks whether the same policy performs well across different scenarios. The judge sees real AWS coordination, the measured optimization tradeoff and a public experience available without credentials.

## Three-minute film

Target a 2:55 cut, including a five-second margin below three minutes. The screenshots listed are authentic captures of the verified release and serve as editing references. Record the genuine AWS sequence in one coordinated session when ready.

| Time | Narration | Picture and action |
| --- | --- | --- |
| 0:00–0:17 | “Imagine a cold night. Three shelters need thirty blankets, but two collection centres have only sixteen. Which shelter should receive the next load? And what happens if two volunteers claim the same urgent delivery?” | Reveal the [hosted entry](final-preview/entry-desktop.png), then the [AWS coordinator board](final-preview/aws-coordinator.png). Hold the available stock and critical shelter recommendation. |
| 0:17–0:35 | “We built WarmRelay to make that choice accountable. The allocator recommends ten blankets for North, the critical shelter. First come, first served would allocate that same load elsewhere. We publish one delivery offer for the volunteers.” | Real coordinator session. Show 10 vs 0 urgent blankets in the fixture comparison, then click **Publish offer**. Cut to both real volunteer boards. |
| 0:35–0:58 | “Both volunteers claim it. One succeeds and the other receives a conflict. DynamoDB commits the inventory reservation and an operation receipt atomically. Version checks prevent conflicting writes, and the same request key safely replays a successful operation.” | Real separate Cognito sessions. Show the two claim outcomes, HTTP 200 and 409 if captured, then the coordinator's 6 available and 10 reserved. Show the AWS diagram from the README during the explanation. |
| 0:58–1:20 | “The winning volunteer cancels before pickup. Ten blankets return to available stock and urgent demand reopens. The coordinator publishes a replacement. The other volunteer collects and delivers it. Now all sixteen blankets are accounted for, with ten delivered to the critical shelter.” | Real cancellation, replacement, claim, pickup and delivery. Use short cuts. Hold the final real board with 6 available, 0 reserved and 10 delivered. |
| 1:20–1:48 | “Would prioritizing urgency also help beyond this example? On five hundred reproducible synthetic scenarios, priority allocated six thousand one hundred urgent blankets versus five thousand thirty for first come, first served. That's twenty-one point three percent more urgent allocation, for one point five percent additional estimated travel.” | Show the [500-case benchmark](final-preview/benchmark-desktop.png). Emphasize the two percentages and absolute values. |
| 1:48–2:10 | “Volunteer availability also constrains which routes can run. After this closure, two drivers can make two trips. Replanning cuts the estimate from thirty-five to twenty-two minutes. Across five hundred original cases, this refinement saves one hundred forty-seven estimated minutes while preserving allocation.” | Show Lab pilot scenario 2 after closing centre 2 → shelter 1. Display routes of 10 and 12 minutes and two eligible volunteers. The [hosted route experiment](final-preview/volunteer-constrained-network.png) is the visual reference. Label 35 minutes as the earlier capped-plan estimate from the audit. |
| 2:10–2:32 | “These are fictional proposed allocations. We separately validate the Adaption pilot, derive request-order trials, and check both policies against an independent route oracle. On AWS, Cognito authenticates users and Lambda handles transactions through DynamoDB. The deployed API and its conflict handling have been tested.” | Briefly switch to the [Adaption pilot](final-preview/adaption-pilot.png) and [derived trials](final-preview/derived-order.png). Show the README's AWS diagram and evidence table, including 48 Python and seven browser tests. |
| 2:32–2:55 | “WarmRelay helps coordinators choose a feasible delivery, volunteers claim it safely, and supplies recover from disruptions. Anyone can try this eight-step guided scenario without creating an account. We’re Sidhesh and Suyash, and this is WarmRelay.” | Cut to the [password-free guided demo](https://main.d1ay6pr129wze4.amplifyapp.com/?guide=1). Show the [simulated claim conflict](final-preview/guide-claim-race.png) and [final conservation result](final-preview/guide-impact.png) with “Guided local simulation” visible. End with WarmRelay, the team names and the [public prototype URL](https://main.d1ay6pr129wze4.amplifyapp.com/). |

### Recording cues

- Keep the film anchored to the shortage and cancelled delivery. Show one decision per shot, holding the conflict and conservation totals long enough to read.
- Use the actual screenshots as freeze frames and transitions. Label the local simulation, synthetic benchmark and genuine AWS footage throughout.
- The two percentages compare proposed allocations and summed estimated travel against FCFS in the original 500 scenarios. The 147-minute estimate compares volunteer-constrained priority with the previous truncation method.
- Use real authenticated browser footage for AWS mutation evidence. The guided screenshot shows local IndexedDB simulation. Previously observed genuine HTTP 200/409 outcomes, idempotency and receipts are documented in the [AWS verification record](backend-intelligence.md#pr-1-review-and-live-aws-verification).
- Hide passwords, authorization headers, session tokens, cookies, AWS account details and private file paths. Use synthetic account names only. Record at 1920×1080 or 1440×960 with readable UI text and captions.

## Coordinated recording runbook

The shared AWS demonstration is reserved for recording. Rehearse with the isolated password-free guide during preparation.

### Before recording

1. Agree on the recording window. Sidhesh operates the coordinator and monitors AWS, while Suyash operates the volunteer views and captures footage. Three independent browser profiles or isolated contexts are needed for the coordinator and two volunteers.
2. Pre-sign in using the private demo accounts. Begin screen recording after authentication. On the coordinator board, confirm 16 available, 0 reserved, 0 delivered and no runs. A fresh read is sufficient to check readiness.
3. Prepare Scenario Lab and the password-free guide in separate windows. The guided walkthrough can be rehearsed repeatedly in its isolated fixture.
4. If the shared state differs from the initial fixture at recording time, the authorized AWS operator coordinates a reset after every live user stops. Use the existing [admin maintenance procedure](frontend-handover.md#admin-only-maintenance). Refresh all three sessions after any reset.

### During genuine AWS capture

| Sequence | Operator action | Expected visible evidence |
| --- | --- | --- |
| 1 | Coordinator selects **Publish offer** | One OPEN delivery, stock still 16 available |
| 2 | Both volunteers refresh until they see the same offer. Turn off Auto refresh in both views, then trigger **Claim delivery** closely together | One success, one conflict, ten reserved and ten incoming |
| 3 | Successful volunteer selects **Cancel delivery**, then **Confirm cancellation** | 16 available, zero reserved and the critical recommendation returns |
| 4 | Coordinator refreshes and publishes the replacement | A new open delivery |
| 5 | Other volunteer refreshes, claims, selects **Confirm pickup**, then **Confirm delivery** | Delivered state, 6 available, 0 reserved, 10 delivered |

If a stale screen disappears before the second claim, show the actual result and retry only after a coordinated fresh reset. Capture actual HTTP status evidence if useful, using a filtered Network view with request headers hidden. Preserve the successful recording before cleanup.

### After recording

After both team members finish using the live demo, coordinate one reset if necessary and independently confirm the initial coordinator state. The password-free guided mode and Scenario Lab remain accessible to judges.

If AWS access is unavailable during recording, use the guided demo for the full narrative, label it “Local simulation,” and show the [prior genuine AWS verification](backend-intelligence.md#pr-1-review-and-live-aws-verification) and [hosted coordinator capture](final-preview/aws-coordinator.png) as separate evidence. Describe the genuine mutation tests as previously verified.

## Short submission description

WarmRelay coordinates winter relief when blankets and volunteers are scarce. It prioritizes feasible deliveries by urgency, intake deadline and travel time, prevents conflicting claims through atomic DynamoDB transactions, and releases inventory when a volunteer cancels before pickup. A reproducible benchmark of 500 synthetic scenarios allocated 21.3% more urgent blankets than first come, first served with 1.5% additional estimated travel. In its isolated Scenario Lab, explicitly optimizing within volunteer capacity saved 147 estimated travel minutes versus truncating an already optimized plan while preserving allocation. The AWS-hosted prototype uses Amplify, Cognito, API Gateway, Lambda, DynamoDB and CloudWatch. Genuine AWS transaction tests verified claim contention, recovery, idempotency and inventory conservation. Judges can explore a password-free guided simulation and compare the seeded benchmark, Adaption pilot and derived order trials.

## Submission assets

- [Public prototype](https://main.d1ay6pr129wze4.amplifyapp.com/)
- [Password-free walkthrough](https://main.d1ay6pr129wze4.amplifyapp.com/?guide=1)
- [Scenario Lab](https://main.d1ay6pr129wze4.amplifyapp.com/?lab=1)
- [GitHub repository](https://github.com/sidhesh0706/WarmRelay)
- [Hosted screenshot gallery](prototype-verification.md#final-screenshots)
- [Benchmark methodology](scenario-lab.md) and [transaction audit](backend-intelligence.md)
