# Judge walkthrough

Open **Try the guided demo** on WarmRelay's entry screen or visit `/?guide=1` on the frontend. No account or private credentials are needed. The ordinary local fixtures also provide a link that opens the guide in a new tab.

The walkthrough is an isolated **local synthetic fixture**. It reuses the existing IndexedDB fixture adapter and operation constructors, including role access, expected versions, UUID idempotency keys, serialized claim transactions and cancellation logic. The guide uses a unique storage key in the same fixture store, so restarting or completing it leaves the regular local fixture untouched. Reloading the page starts a fresh guided scenario. The recorded competition demonstration covers genuine AWS operations separately.

## Eight steps

| Step | Reviewer action | Observed behavior |
| --- | --- | --- |
| 1. Shortage | Inspect the stock and shelter demand | 16 blankets available against 30 requested, including 10 critical blankets |
| 2. Allocate | Compare priority first and FCFS | The fixture recommends the critical shelter. Original proposed urgent allocation is 10 vs 0 blankets, with estimated travel of 18 vs 7 minutes |
| 3. Publish | Publish the recommended offer | OPEN, version 1. Stock stays available |
| 4. Race | Prepare two volunteers and race their claims | Two independent UUID operations reference the same run and expected version |
| 5. Resolve | Observe both results and cancel the winning claim | One local claim succeeds; the other receives fixture error 409 ALREADY_CLAIMED. The winner reserves ten blankets |
| 6. Restore | Inspect recovery and publish a replacement | The cancelled run is version 3. Reservation and unmet demand are restored |
| 7. Deliver | Claim the replacement, confirm pickup, confirm handoff | The other volunteer completes the run at version 4 |
| 8. Impact | Review the final inventory and demand ledger | 10 critical blankets delivered, 6 still available, 0 reserved and 0 in transit |

The two claim calls are submitted concurrently with `Promise.allSettled` through the same adapter. The guide reads their actual results and checks the winning assignee and run version against the coordinator snapshot before proceeding. The displayed error is a local fixture error following the HTTP-compatible contract, without an HTTP request. The original operations are retained on retry and each successful step refreshes all three role-specific boards. The existing recommendation and policy comparison are the fixed fixture's data. Conservation and final impact are calculated from refreshed counters.

The Coordinator, Volunteer 1 and Volunteer 2 selectors display the regular role-filtered dashboards. The guided action is the mutation control, so browsing those boards cannot accidentally skip a stage.

## Verification

Run the frontend suite with `npm test` and `npm run build`. The Playwright guide test blocks outside-origin requests, checks all stages, actual race outcomes, reservation restoration, pickup and delivery, final conservation, restart, role switching and accessibility. It also opens an ordinary fixture beforehand and verifies its original open run is preserved throughout. A second judge walkthrough is opened and restarted in the same browser profile while the first guide holds its reservation. The guide is verified at desktop, tablet and phone widths, including 320 px.

No Cognito credentials are used by the guide.
