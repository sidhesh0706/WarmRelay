# WarmRelay | The last full load

**Target runtime 2:50.** Record both voices if possible. Keep the final YouTube runtime strictly below 3:00 including any title or closing frames. Open on the shortage itself. Use hard cuts between prepared tabs and leave the numbers visible as you speak.

## Recording setup

Prepare the [guided simulation](https://main.d1ay6pr129wze4.amplifyapp.com/?guide=1), [public race panel](https://main.d1ay6pr129wze4.amplifyapp.com/), [receipt evidence](adaptive-demand-verification.md#live-contention) and [Scenario Lab](https://main.d1ay6pr129wze4.amplifyapp.com/?lab=1). In a separate browser profile, sign in as coordinator before recording. Show only the application window. Hide bookmarks, accounts, notifications, headers and console output. Keep the editor unsaved. On camera, label each switch between a draft, a recorded trial and the simulation. The public panel shows separate recorded trials, each starting with a published North offer. No live writes or reset are needed.

## Voiceover and shots

### 0:00–0:16 · Suyash | One load

*Show the guided shortage. Hold on 30 requested, 10 at Campus and 6 at Community. Overlay “Guided simulation” and keep the fixture label visible.*

> It's a cold night. Three shelters need thirty blankets. We have sixteen. Ten at Campus, six at Community. Each trip needs ten from one location. We can send one load. Who gets it?

### 0:16–0:34 · Suyash | Why North?

*Click See the recommendation. Frame Market and North together. Publish the guided offer, then pause.*

> Market asked first. North has a critical need. WarmRelay checks intake deadlines, then ranks feasible trips by urgency, deadline and travel time. North gets the offer. Publishing it leaves all sixteen blankets available.

### 0:34–0:52 · Sidhesh | The call that changes the plan

*Cut to the real coordinator dashboard. Label “AWS-connected · draft only”. Open North, type 0, show incoming protected and left to allocate. Close without saving.*

> Then North calls. Another group has covered its request. Here on our AWS dashboard, I can change demand and urgency. Watch the incoming count. We can withdraw an open offer, but we must protect committed trips.

### 0:52–1:17 · Sidhesh | Who committed first?

*Open What if demand changes mid-claim? Keep “Recorded AWS trials” visible. Show Demand edit first, then Claim first. Pause over each 409.*

> We sent the edit and the claim together to our AWS API. When the edit won, North's offer disappeared. The stale claim got a conflict, and East became the next recommendation. When the claim won, ten blankets stayed reserved for North. The edit got the conflict instead.

### 1:17–1:38 · Sidhesh | Show the proof

*Show the [architecture diagram](architecture.md) with the live path enlarged, then the two timestamped rows under Live contention. Highlight publish plus winner. Keep the source label legible.*

> Cognito verifies identity. API Gateway sends the request to Lambda. DynamoDB commits inventory and a receipt together. Retrying with the same key returns that receipt. We checked both races. Each had just two writes, publication and the winner.

### 1:38–2:08 · Suyash | Finish the delivery

*Return to the paused guided simulation. Prepare competing claims, race, cancel, publish replacement, claim, pick up and deliver. Hold on the conservation equation.*

> Back in the simulation, North still needs its delivery. Two volunteers see the same offer. One gets it. The other sees a conflict. Then the driver cancels before pickup. All sixteen blankets are available again. We publish a replacement. The second volunteer claims it, picks up and delivers. Ten at North. Six at Community. Every blanket accounted for.

### 2:08–2:36 · Suyash | Does prioritizing help?

*Open Scenario Lab → Seeded evaluation → Original. Hold on both percentages, then the 105 and 395 counts. Keep “Synthetic scenarios” visible.*

> Does that choice hold up beyond one night? We varied stock, volunteers and arrival order in five hundred synthetic scenarios. The Lab plans within driver capacity. Compared with first come, first served, priority allocated one thousand seventy more blankets to urgent requests. That's a 21.3 percent gain for 1.5 percent more estimated travel. Urgent coverage improved in 105 cases and tied in 395.

### 2:36–2:50 · Sidhesh | Close the loop

*Return to the two race outcomes, then end on the guided demo link. Include both names and roles in the last shot.*

> Our benchmark measures proposed allocations. AWS tests verify what happens when people act on them. WarmRelay lets coordinators change the plan while keeping a promise already made.

## Submission writeup

WarmRelay helps winter relief teams decide where the next ten blankets should go when supplies are scarce and shelter needs change. It prioritizes feasible trips by urgency, intake deadline and travel. A coordinator can revise demand, withdraw obsolete offers and recover from a cancellation while protecting committed deliveries.

Our Amplify-hosted React app uses Cognito, API Gateway, Lambda and DynamoDB. We observed both outcomes of a real demand-edit versus volunteer-claim race on synthetic AWS fixtures and audited 19 transaction receipts across four runs. In a separate offline evaluation of 500 seeded synthetic scenarios, priority planning allocated 21.3% more urgent blankets than first come, first served at 1.5% more estimated travel. The password-free walkthrough simulates the complete relay. The public evidence panel presents recorded AWS outcomes.

Sidhesh built the backend, AWS deployment, adaptive demand operation and volunteer-constrained evaluation. Suyash built the dispatch interface, Scenario Lab, guided demo and adaptive activity experience. We used OpenAI ChatGPT and Codex for planning, coding, testing, review and documentation. Adaption Invent-a-Dataset generated a separate fictional pilot. [Team contributions, attributions and licenses](credits.md).

[Submission checklist](submission-checklist.md)
