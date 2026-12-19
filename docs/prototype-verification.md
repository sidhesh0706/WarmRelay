# Integrated prototype verification

## Frozen application release · December 19, 2026

PR #10 merged as `a3fdcdb` from reviewed head `9916a1a`. The merge tree matched the tested head. Amplify main job 5 succeeded. All 18 hosted files and the root HTML matched the local production build byte for byte. No backend deployment or reset was required.

| Check | Evidence |
| --- | --- |
| Local validation | 56 Python tests and 10 Playwright tests passed. TypeScript, Vite production build, SAM lint and build passed. Local adapter tests intercept requests. The suite includes axe scans, keyboard focus restoration and responsive checks down to 320 CSS pixels. |
| Hosted public experience | Edge at 1440 x 960 and 390 x 844 with touch emulation completed the guided claim race, cancellation, replacement, pickup and delivery. Both finished with 6 available and 10 delivered. The Lab displayed 500 seeded cases, 61 accepted pilot cases and 366 order trials. A road closure yielded two planned trips. Both recorded race outcomes rendered. |
| Hosted authenticated experience | Coordinator at both widths and a separate volunteer at each width received genuine GET 200 responses. North's editor previewed seven outstanding with STANDARD urgency. The draft was closed without saving. Volunteer responses contained no shelter or hub details and no edit control rendered. No application API POSTs or page errors were observed. |
| Live data and evidence | Consistent DynamoDB reads before and after matched the initial state, revision 0 and the same generation. All 19 prior receipts remained in four groups of 14, 2, 1 and 2. Each two-write group matched the panel's UTC interval, publication and winning operation. Rejected requests have no committed receipt. Their HTTP codes come from the [original AWS test capture](adaptive-demand-verification.md#live-contention). |

The [activity panel](architecture.md#what-the-interface-knows) reports observed changes in this view. Edit comparisons, conflict messaging and timeline updates were tested with local responses in this release. The prior AWS release verified real mutations. No physical phone or full assistive-technology certification was part of this audit.

### Hosted release gallery

- [Entry on desktop](final-preview/entry-desktop.png) and [phone viewport](final-preview/entry-mobile.png)
- [Edit wins](final-preview/edit-first.png) and [claim wins](final-preview/claim-first-desktop.png), including [narrow layout](final-preview/claim-first-mobile.png)
- [Coordinator draft](final-preview/editor-desktop.png) and [mobile editor](final-preview/editor-mobile.png)
- [Guided conflict](final-preview/guide-claim-race.png) and [delivered result](final-preview/guide-impact.png)
- [Original benchmark](final-preview/benchmark-desktop.png), [mobile](final-preview/benchmark-mobile.png), [pilot](final-preview/adaption-pilot.png), [order trials](final-preview/derived-order.png) and [constrained routes](final-preview/volunteer-constrained-network.png)
- [Coordinator](final-preview/aws-coordinator.png), [volunteer desktop](final-preview/aws-vol-01.png) and [volunteer mobile](final-preview/aws-vol-02.png)

## Earlier verification records

The following sections preserve earlier releases and their original counts. See [adaptive demand and Amplify job 4](adaptive-demand-verification.md) for the live transaction audit.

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

The AWS operator profile session had expired during this first browser run, so it initially left the demonstration in the completed delivery state. Operator access was subsequently restored and the demo reset before hosted acceptance. See the [reset instructions](frontend-handover.md#admin-only-maintenance). No real inventory or user data was used.

## Hosting readiness

A static Vite build archive was prepared and checked against all ten output files, with index.html at the ZIP root, the real public API URL present and none of the actual demo passwords included. The operator-local artifact is named warmrelay-frontend-4b7da2b.zip. SHA-256:

```
8b8f2169220bf80ef75168b3c8d46f1b8875cbcc3610b3e2ba5434c6f5ae2717
```

## Public AWS Amplify deployment

**Live prototype:** [WarmRelay](https://main.d1ay6pr129wze4.amplifyapp.com)

On December 19, 2026 (IST), an authorized operator restored the AWS CLI session and hosted the verified production archive on Amplify in ap-south-1, app WarmRelay, branch main, deployment job 1. Amplify reported SUCCEED. Unauthenticated public HTTPS returned 200, and the deployed index.html and entry JavaScript/CSS matched the locally verified build byte-for-byte.

The existing warmrelay-dev CloudFormation stack reached UPDATE_COMPLETE. The reviewed original packaged SAM template change set modified only DispatchApi with no replacement. Existing stack outputs and Lambda CodeSha256 remained identical. CORS allows the exact hosted HTTPS origin and both existing local origins. All three valid origins returned HTTP 204 to OPTIONS with the Authorization, Content-Type and Idempotency-Key headers. An unrelated origin received no CORS allow-origin header.

### Hosted end-to-end acceptance

Three independent Edge browser contexts used the deployed public URL and genuine Cognito SRP. All three sign-ins and role-specific GET requests returned HTTP 200. Desktop coordinator and mobile volunteer dashboards rendered without horizontal overflow or JavaScript page errors.

| Hosted browser action | Actual observation |
| --- | --- |
| Initial allocation | North critical shelter recommended, priority 10 urgent versus FIFO 0 urgent |
| Publish | 201, OPEN, available stock unchanged |
| Concurrent claims | 200 and 409, conflict shown in losing browser, single owner and 10 reserved/incoming |
| Cancellation | 200, exact stock and demand restored, replacement shown |
| Replacement, claim, pickup, delivery | 201, 200, 200, 200, final version 4 and 10 delivered |
| Sign-out | Returned to the hosted sign-in page |
| Conservation | 6 available plus 10 delivered, total 16 |

Observed hosted POST status sequence: 201, 200, 409, 200, 201, 200, 200, 200.

An independent strongly consistent DynamoDB audit matched exactly seven committed operation receipts (revisions 1 through 7) against expected actors, operations, HTTP status, run IDs, statuses and versions. Both runs, counters and reservation totals matched the observed UI results. The rejected claim produced no receipt. The operator then restored a new generation with revision 0, 16 available, zero runs and the original shelter demand. All seven audit receipts were retained. A fresh browser visit to the public URL signed in and confirmed the restored coordinator dashboard.

**Current state:** Public hosting and backend ready, complete hosted workflow verified, demo reset for recording. Remaining work is video recording, short write-up and submission.


## Final judge feature integration

PRs #5 (UI refinement), #6 (Scenario Lab) and #7 (guided judge walkthrough) were merged into main at integration commit `2945cb61d694562acb797743e4d2f59c478751f3`. The three overlapping frontend files were reconciled to preserve the richer allocation view, sandbox entry, Scenario Lab link and guided walkthrough. The backend modules, infrastructure template and v1 API contract remained identical.

Independent verification of the combined code:

- 40 Python tests passed, including exact regeneration of the Scenario Lab artifact.
- 6 Playwright browser tests passed, including accessibility, real contract shape via intercepted AWS requests, local race/cancellation, single-tab role switching, Scenario Lab isolation, and independent guided walkthroughs.
- TypeScript and Vite production build passed. Git history and candidate source were scanned for credential-like patterns and actual demo passwords, with zero matches.
- The combined production bundle was served locally. All three real Cognito users signed in and loaded their role-specific boards over AWS. The complete guided walkthrough and Scenario Lab disruption/request-order controls worked. The offline browser context made no external requests, the authenticated browser made no mutation requests, and the AWS coordinator board was unchanged across the check.
- The new static Amplify archive contains 17 verified output files and has SHA-256 `f8382bea1550d394709e3a94e75b0d836abc329ffd6d60920af026521b8406fd`.

The [password-free guided experience](https://main.d1ay6pr129wze4.amplifyapp.com/?guide=1) and [Scenario Lab](https://main.d1ay6pr129wze4.amplifyapp.com/?lab=1) are available on the public deployment. The walkthrough is an isolated synthetic browser scenario. Scenario Lab reports 61 accepted of 100 generated fictional inputs, 39 rejected, and 366 derived request-order trials. The [Scenario Lab evidence](scenario-lab.md) documents the sampling imbalance, validation, limits and reproducible metrics. These are offline results, separate from the genuine AWS hosted workflow established above.

### Public release of the integrated judge features

After AWS operator access was restored, Amplify application WarmRelay, branch main, published deployment job 2 with status SUCCEED. The archive was the verified build of integration commit `2945cb6`. Public HTTPS returned 200 and all 17 hosted files matched the build byte-for-byte.

Independent browser acceptance against the new public Amplify release verified:

- All three real Cognito users signed in and received their correct read-only AWS boards. Live accounts could not switch sandbox roles.
- The guided judge walkthrough completed in an isolated browser context: a local 409 claim conflict, cancellation and replacement, 10/10 critical blankets delivered, and 16 blankets conserved.
- Scenario Lab displayed 61 accepted scenarios, exercised disruption controls, and displayed 366 derived request-order trials.
- Mobile and desktop views rendered without horizontal overflow. There were no JavaScript page errors, external requests from the offline context, or live API mutation requests.

A strongly consistent DynamoDB state read before deployment and after the final browser check produced the same full snapshot SHA-256. The shared generation and revision, physical stock, demand, and runs were unchanged (revision 0, no runs, 16 available). The backend CloudFormation stack remains UPDATE_COMPLETE and the hosted CORS origin is retained.

The integrated public prototype is ready for the final recording and submission.

## Volunteer capacity review on December 19, 2026

This branch was evaluated locally against main `e64e3fc`. The hosted job 2 results above describe the earlier release. This review made no deployment, AWS API calls, inventory changes or paid generation requests.

| Review area | Evidence and limits |
| --- | --- |
| Planning | [Scenario Lab results](scenario-lab.md#seeded-evaluation) cover the new capacity constraint, FCFS and the previous cap. Both plans matched an independent test oracle. The 12 live-policy fixtures still produce 130 vs 70 urgent blankets, 170 each total, and 220 vs 144 summed minutes. |
| Authentication | Reviewed the configured gateway issuer and audience, admin-only accounts, access-token check and single-role gate. New handler tests reject missing or ambiguous roles and malformed or absent UUIDs. The intercepted browser flow checks SRP requests, access tokens, forced refresh, session expiry, sign-out and clearing the tab's access token. No real Cognito tokens were issued during this review. |
| Transactions | Reviewed consistent reads, generation and revision checks, atomic receipt insertion and bounded conflict retries. New synchronized test races cancellation and pickup with the same key. The loser receives 409 IDEMPOTENCY_KEY_REUSED and only the winning response replays. All ten transaction tests passed in 25 further repetitions (250 simulated executions). |
| Recovery | Local tests cover a lost commit reply, generation change, concurrent claims and restoration, 429/503/network retries with the same body and UUID across reload, malformed state and forbidden writes. The guided flow still uses isolated IndexedDB records. |
| Frontend | TypeScript and Vite production build passed with the public configuration. The lazy Lab JS chunk was 455.51 kB (22.28 kB gzip). Only aggregate seeded results are bundled. The 500 raw inputs stay outside the frontend. The lockfile audit via npm reported zero known vulnerabilities at review time. |
| Accessibility | The local Edge suite checked keyboard dataset selection, accessible names, axe scans and layout down to 320 px. The seeded view exercised original and disrupted results, pilot order trials and the alternate route in pilot case 2 with no console warnings, page errors or external requests. Automated checks cover selected states only. |

All 48 Python tests and all seven Playwright tests passed. Run the [reproduction commands](scenario-lab.md#validation-and-reproducibility) with Python 3.13 and the pinned SDK. For installed Edge on Windows, set `$env:WARMRELAY_BROWSER_CHANNEL='msedge'` before `npm test`.

The review found no critical reason to change the deployed allocator, v1 contract, authentication or persistence. Retain the [single-snapshot and reset limits](backend-intelligence.md#limits). The Lab assumes interchangeable drivers and a single dispatch wave. Driver locations, multiple trips, larger networks and field validation remain future work.


## Final product polish and public release (December 19, 2026)

PR #8 was reviewed at head `a4f06575e07bdcaa41638f66cfd3ba2e035f2b5d` against base `e64e3fc`. The complete 48-test Python suite and seven-test Edge browser suite passed before merge. Git confirmed the backend, AWS template, API contract, original Adaption inputs and provenance matched the base. GitHub merged PR #8 at `c4ddcc887b1838e5538f34f903d2f475a2e62fc8`.

The final frontend promotes the guided walkthrough on the landing page, describes the regular browser sandbox and shared AWS workspace, and opens Scenario Lab on the seeded benchmark. The benchmark calculates the relative change from FCFS and shows the absolute quantities, estimated travel cost and individual wins, ties and losses. Three explicit dataset controls distinguish the seeded 500 cases, 61 accepted Adaption inputs and 366 derived request-order trials. The route experiment explains the one-trip-per-eligible-volunteer constraint. The final guide step links directly to the benchmark.

The complete 48 Python tests and seven Playwright tests passed again after polish, with accessibility scans and layout checks down to 320 px. The production TypeScript/Vite build passed with public Cognito and API configuration. The final static archive contained 17 files and its SHA-256 was `61a2a6dc26e52d2ddb14a7a2ea34053872bb6a0fd62e52d40cdff0a352b8fcdc`. A scan checked all build files against the private demo passwords with zero matches.

Amplify app `d1ay6pr129wze4`, branch main, deployment job 3 reported SUCCEED. All 17 hosted files were fetched over HTTPS and matched the local production build byte-for-byte. The deployed index SHA-256 is `db22f589e58b92ad29ca5840acf658e01725340a394dbe92ae2d1abe6a72a1dc`.

| Hosted verification | Result |
| --- | --- |
| Guided walkthrough | Local claim race returned 409 to the losing volunteer, cancellation and replacement completed, 10/10 critical blankets delivered in the fixture, and all 16 blankets conserved. |
| Scenario Lab | Seeded original and disrupted results, accepted pilot inputs, derived order trials and a volunteer-constrained route experiment all rendered and responded. Original seeded results show +21.3% urgent allocation and +1.5% estimated travel against FCFS. |
| Genuine Cognito and API | Three separate browser sessions signed in, each received HTTP 200 from AWS and the appropriate coordinator or volunteer board. Live role switching was unavailable. Sign-out cleared the tab's access token. |
| Shared AWS state | The full DynamoDB state item produced identical canonical SHA-256 before and after deployment and hosted acceptance, `45427d160f89c2ec91f7d5a38a4d930eeb5af24214da19a750ffbc0c39b4c85e`. Revision 0, 16 available, zero runs. |
| Network and operation isolation | Zero unexpected browser errors, outside-origin requests from the offline browser, or API mutations. The CloudFormation backend stack remains UPDATE_COMPLETE. |

The verification used the actual public hosted frontend. Its guided race is a local simulation. Genuine AWS mutation evidence comes from the earlier coordinated live checks documented above. No reset was necessary for this release.

### Final screenshots

See the [current hosted gallery](#hosted-release-gallery).
