# Scenario Lab

Open **Explore Scenario Lab** from the sign-in screen or the **Scenario Lab** link in a dashboard. The standalone route is `/?lab=1`. It loads a bundled, reproducible snapshot and has no backend client, login requirement, persistence or AWS mutations. The existing AWS demo and the twelve-fixture benchmark are independent.

## Dataset provenance

Adaption Invent-a-Dataset was commissioned to generate 100 fictional winter blanket logistics inputs with the transportation/logistics taxonomy. Its estimate was 10 credits for the pilot, which the user approved before the generation call. The exact generation prompt, dataset ID, taxonomy and estimate are in [provenance.json](../data/scenario-lab/provenance.json). No model training or inference run is needed.

**Pilot status:** the generation remained running without a row count or downloadable rows for over 22 minutes on December 19, 2026. The Lab currently bundles a labelled local preview. Adaption's generated data and its benchmark results are pending. Expansion to 500–1,000 rows requires validation of the pilot and an approved separate credit estimate.

### Local preview results

The 12 preview inputs derive from `scripts.benchmark.scenarios()`: shelter order follows the original FCFS request order, deadlines over 60 minutes are compressed into the 88–90 minute range while preserving their relative order, and every case assumes six available ten-blanket volunteers. One deterministic local disruption is attached to each case. The exact preview inputs and source description are committed as [preview.jsonl](../data/scenario-lab/preview.jsonl) and [preview-provenance.json](../data/scenario-lab/preview-provenance.json). All 12 passed schema checks with no duplicates. Three cases each have a scripted closure, delay, shortage or volunteer cancellation.

| Conditions | Metric | Priority first | FCFS |
| --- | --- | ---: | ---: |
| Original | Urgent blankets | 130 | 70 |
| Original | Total blankets | 170 | 170 |
| Original | Estimated travel (min) | 220 | 144 |
| Disrupted | Urgent blankets | 110 | 80 |
| Disrupted | Total blankets | 150 | 150 |
| Disrupted | Estimated travel (min) | 207 | 164 |

With original conditions, priority serves more urgent demand in six cases and ties in six. After the specified disruptions, priority serves more urgent demand in three cases and ties in nine. These results are calculated locally from the preview fixtures and attributed to WarmRelay. They are not results from the Adaption pilot.

## Validation and reproducibility

The schema fixes two collection centres and three shelters in FCFS request order. Each has integer stock or demand from 0 to 40. Shelter priority must be CRITICAL, HIGH or STANDARD. Intake cutoffs are whole minutes from dispatch start (0–90); routes are positive integer minutes (1–60) or null for closures. One to six fictional volunteers have boolean availability and capacity from 0 to 30 blankets. A disruption must reference a valid location, available road or eligible volunteer with an appropriate value.

The importer reads one JSON scenario or one structured JSON completion per source row. A single enclosing JSON code fence may be stripped without rewriting the data. It rejects malformed inputs, unexpected fields (including allocation answers), non-integer quantities, out-of-range values and invalid references. Operational duplicate detection uses canonical JSON excluding the display name, including ordered request and volunteer lists and the original disruption. This detects exact input duplicates, including renamed duplicates. The report records rejected source row numbers and reasons, accepted counts, disruption coverage and the SHA-256 of the canonical input rows.

The evaluator imports the unchanged `allocation_plan` from `backend/warmrelay/domain.py`. Each policy receives the same synthetic state, a fixed dispatch time and explicit FCFS request order. It returns its ordered plan of ten-blanket offers. The Lab then caps that plan to one trip per available volunteer who can carry at least ten blankets. This extra capacity check is specific to the Lab. It does not reoptimize the priority plan under the volunteer limit. Each resulting plan is checked for inventory conservation, demand, route uniqueness, volunteer count and inclusive intake deadlines. The existing allocator stays within its two-by-three search bound (six candidate routes, at most 64 subsets).

For each accepted scenario the evaluator precomputes the original state, its dataset disruption, every original open road's closure or +15 minute delay, a small shortage at each stocked collection centre, and each eligible volunteer's withdrawal. These are independent alternatives to the original state, with no chained mutations. A cancellation in the Lab represents withdrawal before dispatch; the original local AWS-compatible fixture remains the place to explore transactional cancellation after claim.

Metrics are computed from the resulting assigned offers. Urgent blankets are those allocated to CRITICAL or HIGH shelters. Total blankets and summed travel minutes measure proposed allocations across simultaneous trips. They exclude loading, waiting, traffic evolution, subsequent dispatches, and actual delivery outcomes. The dataset is fictional and the benchmark is descriptive of accepted cases only.

Regenerate the browser artifact using Python 3.13 from the repository root:

```powershell
python -m scripts.scenario_lab data/scenario-lab/preview.jsonl --provenance data/scenario-lab/preview-provenance.json
python -m unittest discover -s tests -v
Set-Location frontend
npm test
npm run build
```

No AWS credentials are required. Re-running the same accepted input rows produces the same dataset artifact and benchmark numbers. The app does not execute the Python allocator in the browser.

After the Adaption dataset reaches succeeded, retain the exported JSONL completion rows under `data/scenario-lab/pilot.jsonl` and run:

```powershell
python -m scripts.scenario_lab data/scenario-lab/pilot.jsonl --provenance data/scenario-lab/provenance.json
```

Review accepted and rejected counts, disruption distribution, input coverage, benchmark results and any quality issues before approving additional generation.
