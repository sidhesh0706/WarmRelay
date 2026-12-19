# Scenario Lab

Open **Explore Scenario Lab** from the sign-in screen or the **Scenario Lab** link in a dashboard. The standalone route is `/?lab=1`. It loads a bundled, reproducible snapshot and has no backend client, login requirement, persistence or AWS mutations. The existing AWS demo and the twelve-fixture benchmark are independent.

## Dataset provenance

Adaption Invent-a-Dataset was commissioned to generate 100 fictional winter blanket logistics inputs with the transportation/logistics taxonomy. Its estimate was 10 credits for the pilot, which the user approved before the generation call. The exact generation prompt, dataset ID, taxonomy and estimate are in [provenance.json](../data/scenario-lab/provenance.json). No model training or inference run is needed.

**Pilot status:** the generation succeeded with 100 exported rows on December 19, 2026. The JSONL export contained `enhanced_prompt` and `enhanced_completion`. We retained the exact completion strings in order, with the column renamed to `completion`, in [pilot.jsonl](../data/scenario-lab/pilot.jsonl). The browser bundles only accepted scenarios and computed outcomes.

### Pilot quality

61 of 100 rows passed validation (61%). No operational duplicates were detected among the accepted cases. The 39 excluded rows were 36 invalid disruptions targeting already-closed roads, two withdrawals targeting an ineligible volunteer, and one quantity outside the allowed integer range. The importer did not repair any of those failures.

| Accepted coverage | Count |
| --- | ---: |
| Scripted delays / closures / shortages / cancellations / none | 42 / 4 / 9 / 3 / 3 |
| At least one already-closed road | 34 |
| At least one route missing an intake deadline | 13 |
| Aggregate supply shortage | 29 |
| Fragmented stock below one bundle | 5 |
| No eligible volunteer | 5 |
| At least one available volunteer with insufficient capacity | 13 |
| Requests already ordered by priority | 59 |

The last result exposes a material sampling imbalance. Most generated FCFS inputs already favor urgent shelters. Expansion toward 500–1,000 Adaption rows is deferred because the pilot needs better disruption consistency and request-order diversity before further spending. A revised pilot should vary priority patterns independently of FCFS order, and distinguish pre-disruption roads from closure events.

### Computed benchmark results

| Conditions | Metric | Priority first | FCFS |
| --- | --- | ---: | ---: |
| Original (61) | Urgent blankets | 1,020 | 1,010 |
| Original (61) | Total blankets | 1,090 | 1,090 |
| Original (61) | Estimated travel (min) | 1,714 | 1,704 |
| Disrupted (61) | Urgent blankets | 970 | 960 |
| Disrupted (61) | Total blankets | 1,040 | 1,040 |
| Disrupted (61) | Estimated travel (min) | 1,662 | 1,652 |

Priority serves more urgent demand in one case and ties in 60, under both original and scripted conditions. The observed difference of ten urgent blankets should be interpreted in light of the sampling imbalance.

### Request-order sensitivity (derived trials)

To isolate the influence of request order, the evaluator runs all six FCFS shelter permutations for every accepted original scenario. Inventory, demand, priorities, deadlines, roads and volunteers stay fixed. These are 366 deterministic counterfactual trials from 61 sources, with no additional Adaption generation.

| Metric | Priority first | FCFS |
| --- | ---: | ---: |
| Urgent blankets | 6,120 | 4,780 |
| Total blankets | 6,540 | 6,510 |
| Estimated travel (min) | 10,284 | 11,433 |

Priority serves more urgent demand in 127 trials and ties in 239. The urgent allocation difference is 1,340 blankets (+28.0% relative to FCFS), with 1,149 fewer estimated travel minutes across these repeated order trials. This is an illustrative sensitivity analysis. Because the same scenarios are repeated, it is not an independent 366-scenario benchmark or a prediction of real-world performance.

## Seeded evaluation

Choose **Seeded evaluation** in the offline benchmark to compare the two policies. The interactive map still explores the 61 pilot inputs. Only the [summary](../frontend/src/scenario-lab/seeded.json) ships with the Lab for the additional [500 fictional inputs](../data/scenario-lab/seeded.jsonl). They come from a local [Python generator](../scripts/seeded_evaluation.py) using seed `20261219`. No additional Adaption job was run.

The generator crosses five aggregate stock levels (40%, 60%, 80%, 100%, 120% of requested blankets), five events (none, closure, delay, shortage, withdrawal) and four eligible volunteer bands (0–1, 2, 3, 4–6), with five draws per cell. One of the five low-staffing draws has zero drivers unless a withdrawal needs a valid target. All 500 inputs passed schema and duplicate checks. Invalid inputs fail generation. No outcome filtering or repair occurs.

Each input has one shelter per priority. Before drawing the other attributes the generator shuffles a balanced list of the six arrival orders. Each occurs 83 or 84 times, with 83 already in priority order. Each request needs 10 or 20 blankets and has a 15, 25, 35, 45 or 60 minute cutoff. Stock splits respect the 40-blanket hub limit. Four to six open roads take 5–45 minutes. Volunteers have varying availability and carrying capacity. The baseline includes 300 aggregate shortages, 237 cases with fragmented stock, 337 with closed roads, 367 with a late route, 258 with an available but undersized volunteer and 20 without an eligible volunteer. Categories overlap.

Both policies see the same snapshot. Scripted conditions re-evaluate those same 500 rows once, including 100 unchanged controls. Rows can still tie after a disruption. Wins and losses below are per input from priority's perspective. More blankets and fewer travel minutes are favorable within their own columns.

| Conditions | Metric | Priority | FCFS | Wins | Ties | Losses |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Original | Urgent blankets | 6,100 | 5,030 | 105 | 395 | 0 |
| Original | Total blankets | 7,790 | 7,740 | 5 | 495 | 0 |
| Original | Summed travel (min) | 16,249 | 16,005 | 69 | 359 | 72 |
| Scripted | Urgent blankets | 5,360 | 4,380 | 95 | 405 | 0 |
| Scripted | Total blankets | 6,730 | 6,690 | 4 | 496 | 0 |
| Scripted | Summed travel (min) | 14,367 | 14,299 | 66 | 376 | 58 |

In the original cases the urgent difference is **+1,070 blankets (+21.3% relative to FCFS)** at a cost of **244 additional travel minutes**. Travel depends on trip count. Even among the 393 original cases with equal urgent and total volumes, priority was faster in 21, tied in 357 and slower in 15. Input 023 illustrates why. A single volunteer serves CRITICAL in 32 minutes while FCFS serves HIGH in 21. Both count as ten urgent blankets. Priority ranks CRITICAL first.

The strata are a controlled stress test. They do not model field frequencies, repeated priority classes, driver locations, varying bundle sizes or multi-stop trips. The 500 inputs, their scripted conditions, the Adaption pilot, and the derived order trials have separate denominators. None measures delivered aid.

## When the volunteer limit matters

Each available volunteer able to carry at least ten blankets can make one trip. Because all trips carry exactly ten and any eligible volunteer can serve any route, the count of eligible people is an exact upper bound on simultaneous trips. A capacity of 30 still permits one trip.

The Lab keeps the original priority plan when it fits and assigns zero trips when nobody is eligible. Otherwise it searches route subsets within the trip limit, stock at each hub and demand at each shelter. Closed and late routes are excluded. One trip per pair is allowed and an arrival exactly at cutoff is valid. The objective maximizes served bundle counts lexicographically by (CRITICAL, HIGH, STANDARD), then earlier deadline within each class, before minimizing total travel and breaking ties by stable route order. FCFS processes requests in arrival order and takes the nearest feasible hub until capacity runs out. Stopping this greedy policy early gives the same result as taking its prefix. No live AWS logic changes.

| Same 500 inputs | Old priority cap (min) | Replanned (min) | Shorter | Equal | Longer |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original | 16,396 | 16,249 | 9 | 491 | 0 |
| Scripted | 14,475 | 14,367 | 6 | 494 | 0 |

Urgent and total blankets were unchanged in every paired comparison against the old cap. The 147 and 108 minutes saved are separate estimates. Input 324 shows the mechanism. The full plan saves centre 2 for a standard trip and sends centre 1 to HIGH in 42 minutes. With only one driver, the HIGH trip can use centre 2 in seven minutes. In the pilot, the original, scripted and order-trial totals stayed unchanged. Nine interactive variants improved. To see one, pick pilot scenario 2 and close centre 2 → shelter 1. The two-driver plan uses 10 + 12 minutes instead of 10 + 25.

## Validation and reproducibility

The schema fixes two collection centres and three shelters in FCFS request order. Each has integer stock or demand from 0 to 40. Shelter priority must be CRITICAL, HIGH or STANDARD. Intake cutoffs are whole minutes from dispatch start (0–90); routes are positive integer minutes (1–60) or null for closures. One to six fictional volunteers have boolean availability and capacity from 0 to 30 blankets. A disruption must reference a valid location, available road or eligible volunteer with an appropriate value.

The importer reads one JSON scenario or one structured JSON completion per source row. A single enclosing JSON code fence may be stripped without rewriting the data. It rejects malformed inputs, unexpected fields (including allocation answers), non-integer quantities, out-of-range values and invalid references. Operational duplicate detection uses canonical JSON excluding the display name, including ordered request and volunteer lists and the original disruption. This detects exact input duplicates, including renamed duplicates. The report records rejected source row numbers and reasons, accepted counts, disruption coverage and the SHA-256 of the canonical input rows.

The evaluator imports the unchanged `allocation_plan` from `backend/warmrelay/domain.py` for the initial plans. The extra volunteer constraint is specific to the Lab. A separate [test oracle](../tests/test_seeded_evaluation.py) enumerates up to 64 route masks and ranks sorted served trips padded with missing trips, independently of the optimizer's tier counts. It also simulates FCFS one request at a time. Tests compare the exact ordered routes, inventory and demand balances, quantities and travel for both policies across 1,000 seeded snapshots, 989 pilot variants and 366 derived trials. These checks include repeated states.

For each accepted scenario the evaluator precomputes the original state, its dataset disruption, every original open road's closure or +15 minute delay, a small shortage at each stocked collection centre, and each eligible volunteer's withdrawal. These are independent alternatives to the original state, with no chained mutations. A cancellation in the Lab represents withdrawal before dispatch; the original local AWS-compatible fixture remains the place to explore transactional cancellation after claim.

Metrics are computed from the resulting assigned offers. Urgent blankets are those allocated to CRITICAL or HIGH shelters. Total blankets and summed travel minutes measure proposed allocations across simultaneous trips. They exclude loading, waiting, traffic evolution, subsequent dispatches, and actual delivery outcomes. The dataset is fictional and the benchmark is descriptive of accepted cases only.

Regenerate the browser artifact using Python 3.13 from the repository root:

```powershell
python -m scripts.scenario_lab data/scenario-lab/pilot.jsonl --provenance data/scenario-lab/provenance.json
python -m scripts.seeded_evaluation
python -m unittest discover -s tests -v
Set-Location frontend
npm test
npm run build
```

No AWS credentials are required. Use Python 3.13 with the SDK pinned in `backend/requirements.txt` for the full transaction suite. The seeded report includes the SHA-256 of the canonical JSON array of inputs. Re-running both generators reproduces the artifacts and benchmark numbers. The app does not execute the Python allocator in the browser.

The existing 12-case benchmark remains separate and still produces 130 vs 70 urgent blankets, 170 vs 170 total, and 220 vs 144 estimated travel minutes. No AWS resources were accessed during this evaluation.
