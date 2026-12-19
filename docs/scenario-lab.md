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

## Validation and reproducibility

The schema fixes two collection centres and three shelters in FCFS request order. Each has integer stock or demand from 0 to 40. Shelter priority must be CRITICAL, HIGH or STANDARD. Intake cutoffs are whole minutes from dispatch start (0–90); routes are positive integer minutes (1–60) or null for closures. One to six fictional volunteers have boolean availability and capacity from 0 to 30 blankets. A disruption must reference a valid location, available road or eligible volunteer with an appropriate value.

The importer reads one JSON scenario or one structured JSON completion per source row. A single enclosing JSON code fence may be stripped without rewriting the data. It rejects malformed inputs, unexpected fields (including allocation answers), non-integer quantities, out-of-range values and invalid references. Operational duplicate detection uses canonical JSON excluding the display name, including ordered request and volunteer lists and the original disruption. This detects exact input duplicates, including renamed duplicates. The report records rejected source row numbers and reasons, accepted counts, disruption coverage and the SHA-256 of the canonical input rows.

The evaluator imports the unchanged `allocation_plan` from `backend/warmrelay/domain.py`. Each policy receives the same synthetic state, a fixed dispatch time and explicit FCFS request order. It returns its ordered plan of ten-blanket offers. The Lab then caps that plan to one trip per available volunteer who can carry at least ten blankets. This extra capacity check is specific to the Lab. It does not reoptimize the priority plan under the volunteer limit. Each resulting plan is checked for inventory conservation, demand, route uniqueness, volunteer count and inclusive intake deadlines. The existing allocator stays within its two-by-three search bound (six candidate routes, at most 64 subsets).

For each accepted scenario the evaluator precomputes the original state, its dataset disruption, every original open road's closure or +15 minute delay, a small shortage at each stocked collection centre, and each eligible volunteer's withdrawal. These are independent alternatives to the original state, with no chained mutations. A cancellation in the Lab represents withdrawal before dispatch; the original local AWS-compatible fixture remains the place to explore transactional cancellation after claim.

Metrics are computed from the resulting assigned offers. Urgent blankets are those allocated to CRITICAL or HIGH shelters. Total blankets and summed travel minutes measure proposed allocations across simultaneous trips. They exclude loading, waiting, traffic evolution, subsequent dispatches, and actual delivery outcomes. The dataset is fictional and the benchmark is descriptive of accepted cases only.

Regenerate the browser artifact using Python 3.13 from the repository root:

```powershell
python -m scripts.scenario_lab data/scenario-lab/pilot.jsonl --provenance data/scenario-lab/provenance.json
python -m unittest discover -s tests -v
Set-Location frontend
npm test
npm run build
```

No AWS credentials are required. Re-running the same accepted input rows produces the same dataset artifact and benchmark numbers. The app does not execute the Python allocator in the browser.

The existing 12-case benchmark remains separate and still produces 130 vs 70 urgent blankets, 170 vs 170 total, and 220 vs 144 estimated travel minutes. No AWS resources were accessed during this evaluation.
