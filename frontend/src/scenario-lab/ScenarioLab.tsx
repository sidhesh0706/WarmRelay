import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Clock3, FlaskConical, Package, Users, Warehouse, House, TriangleAlert, Route } from 'lucide-react'
import { useMemo, useState } from 'react'
import data from './dataset.json'
import seeded from './seeded.json'
import { applyEvent, describeEvent, eligible, hubName, policyLabels, shelterName } from './model'
import type { Case, Dataset, Metrics, Plan, Policy, Scenario } from './model'
import './lab.css'

const dataset = data as unknown as Dataset
const policies = Object.keys(policyLabels) as Policy[]
const total = (items: number[]) => items.reduce((a, b) => a + b, 0)
const number = (n: number) => n.toLocaleString('en-IN')
const change = (n: number) => n > 0 ? '+' + number(n) : number(n)
const percentChange = (value: number, baseline: number) =>
  baseline ? ((value - baseline) / baseline * 100).toFixed(1) : null

function LabBrand() {
  return <div className="brand"><span className="brand-mark"><FlaskConical size={21} aria-hidden="true"/></span>WarmRelay <span className="lab-brand-divider"/> <span className="lab-brand-label">Scenario Lab</span></div>
}

function Comparison({ results, aggregate = false }: { results: Record<Policy, Metrics>; aggregate?: boolean }) {
  const first = results.priorityFirst
  const fcfs = results.firstComeFirstServed
  const fields: { key: keyof Metrics; label: string; unit: string }[] = [
    { key: 'urgentBlanketsAllocated', label: 'Urgent blankets', unit: 'blankets' },
    { key: 'totalBlanketsAllocated', label: 'Total allocated', unit: 'blankets' },
    { key: 'estimatedMinutes', label: 'Estimated travel', unit: 'min' },
  ]
  const urgentPercent = percentChange(first.urgentBlanketsAllocated, fcfs.urgentBlanketsAllocated)
  const travelPercent = percentChange(first.estimatedMinutes, fcfs.estimatedMinutes)
  const signedPercent = (value: string) => (Number(value) > 0 ? '+' : '') + value + '%'
  return <div className="lab-comparison">
    <div className="lab-comparison-head"><div><span>Urgent blankets allocated</span><strong>{aggregate && urgentPercent !== null ? signedPercent(urgentPercent) : change(first.urgentBlanketsAllocated - fcfs.urgentBlanketsAllocated) + ' blankets'}</strong>{aggregate && <small>{change(first.urgentBlanketsAllocated - fcfs.urgentBlanketsAllocated)} blankets vs FCFS</small>}</div>
      <div><span>Estimated travel cost</span><strong>{aggregate && travelPercent !== null ? signedPercent(travelPercent) : change(first.estimatedMinutes - fcfs.estimatedMinutes) + ' min'}</strong>{aggregate && <small>{change(first.estimatedMinutes - fcfs.estimatedMinutes)} min vs FCFS</small>}</div></div>
    <div className="lab-legend"><span><i className="lab-priority-key"/>Priority first</span><span><i className="lab-fcfs-key"/>FCFS</span></div>
    {fields.map(({ key, label, unit }) => {
      const max = Math.max(first[key], fcfs[key], 1)
      return <div className="lab-metric" key={key}><h3>{label}</h3>
        {policies.map(policy => <div className="lab-bar-row" key={policy}><div className="lab-bar-track" aria-hidden="true"><div className={policy} style={{ width: results[policy][key] / max * 100 + '%' }}/></div>
          <strong><span className="sr-only">{policyLabels[policy]} </span>{number(results[policy][key])} <small>{unit}</small></strong></div>)}
      </div>
    })}
    <p className="lab-caption">{aggregate ? 'Sum across the displayed cases or trials. ' : ''}Proposed dispatches only. Travel is summed across trips, not elapsed time.</p>
  </div>
}

const hubY = [34, 69]
const shelterY = [25, 50, 75]

function Network({ scenario, plan, selected, select, policy }: { scenario: Scenario; plan: Plan; selected: string; select: (key: string) => void; policy: Policy }) {
  return <div className="lab-network">
    <div className="lab-network-top"><div><strong>Logistics network</strong><span>Offline route schematic</span></div><span className="lab-network-key"><i/> {policyLabels[policy]}</span></div>
    <div className="lab-map">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {scenario.routes.flatMap((row, h) => row.map((eta, s) => {
          const assigned = plan.offers.some(offer => offer.hub === h && offer.shelter === s)
          const active = selected === `${h}-${s}`
          return <path key={`${h}-${s}`} className={`lab-edge ${assigned ? 'allocated' : eta === null ? 'closed' : eta > scenario.shelters[s].deadline ? 'late' : ''} ${active ? 'selected' : ''}`}
            d={`M 25 ${hubY[h]} C 45 ${hubY[h]}, 55 ${shelterY[s]}, 75 ${shelterY[s]}`}/>
        }))}
      </svg>
      <span className="lab-map-label lab-hub-label">Supply</span><span className="lab-map-label lab-shelter-label">Demand · FCFS order</span>
      {scenario.hubs.map((hub, h) => <div className="lab-pin lab-hub" style={{ top: hubY[h] + '%' }} key={h}>
        <Warehouse size={19} aria-hidden="true"/><span><b>Centre {h + 1}</b><small>{hub.stock} available</small></span></div>)}
      {scenario.shelters.map((shelter, s) => <div className={`lab-pin lab-shelter ${shelter.priority.toLowerCase()}`} style={{ top: shelterY[s] + '%' }} key={s}>
        <House size={19} aria-hidden="true"/><span><b>Shelter {s + 1}</b><small>{shelter.priority.toLowerCase()} · {shelter.demand}</small></span></div>)}
    </div>
    <div className="lab-route-grid">
      {scenario.routes.flatMap((row, h) => row.map((eta, s) => {
        const assigned = plan.offers.some(offer => offer.hub === h && offer.shelter === s)
        const label = eta === null ? 'Closed' : eta > scenario.shelters[s].deadline ? `${eta} min · late` : `${eta} min${assigned ? ' · planned' : ''}`
        return <button type="button" key={`${h}-${s}`} aria-pressed={selected === `${h}-${s}`} onClick={() => select(`${h}-${s}`)}><span>C{h + 1} → S{s + 1}</span><strong>{label}</strong></button>
      }))}
    </div>
  </div>
}

function Experiment({ item }: { item: Case }) {
  const [mode, setMode] = useState('baseline')
  const [policy, setPolicy] = useState<Policy>('priorityFirst')
  const [route, setRoute] = useState('0-0')
  const variant = item.variants[mode]
  const scenario = useMemo(() => applyEvent(item.scenario, variant.event), [item, variant])
  const plan = variant.policies[policy]
  const originalPlan = item.variants.baseline.policies[policy]
  const [h, s] = route.split('-').map(Number)
  const eta = scenario.routes[h][s]
  const stock = total(scenario.hubs.map(hub => hub.stock))
  const demand = total(scenario.shelters.map(shelt => shelt.demand))
  const urgent = total(scenario.shelters.map(shelt => shelt.priority === 'STANDARD' ? 0 : shelt.demand))
  const plannedAt = (shelter: number) => plan.offers.filter(o => o.shelter === shelter).length * 10

  function changeMode(next: string) {
    setMode(next)
  }

  return <>
    <div className="lab-totals" aria-label="Current scenario conditions">
      {[[Package, 'Available blankets', stock], [TriangleAlert, 'Urgent demand', urgent], [House, 'Total demand', demand], [Users, 'Eligible volunteers', eligible(scenario)]].map(([Icon, label, value]) => {
        const MetricIcon = Icon as typeof Package
        return <div key={String(label)}><span><MetricIcon size={17} aria-hidden="true"/>{String(label)}</span><strong>{String(value)}</strong></div>
      })}
    </div>
    <section className="lab-command" aria-label="Scenario experiment">
      <Network scenario={scenario} plan={plan} selected={route} select={setRoute} policy={policy}/>
      <div className="lab-controls">
        <h2>Stress-test dispatch</h2>
        <div className="lab-field"><label htmlFor="lab-variant">Conditions</label>
          <select id="lab-variant" value={mode} onChange={event => changeMode(event.target.value)}>
            <option value="baseline">Original conditions</option>
            <option value="scripted">Dataset disruption · {describeEvent(item.scenario.disruption)}</option>
            {Object.keys(item.variants).filter(k => k !== 'baseline' && k !== 'scripted').map(key =>
              <option key={key} value={key}>{describeEvent(item.variants[key].event)}</option>)}
          </select>
        </div>
        <div className={`lab-event ${variant.event.type === 'none' ? 'lab-event-original' : ''}`} role="status">
          {variant.event.type === 'none' ? <Clock3 size={18} aria-hidden="true"/> : <TriangleAlert size={18} aria-hidden="true"/>}
          <span>{describeEvent(variant.event)}</span>
        </div>
        <div className="lab-field"><span className="lab-field-label">Display policy</span>
          <div className="lab-policy" role="group" aria-label="Display policy">{policies.map(p =>
            <button key={p} type="button" aria-pressed={policy === p} onClick={() => setPolicy(p)}>{policyLabels[p]}</button>)}</div>
          <p className="lab-caption">{policy === 'priorityFirst'
            ? 'Selects the best feasible set of routes within the volunteer limit. Critical need comes first, then high and standard, with earlier cutoffs and shorter travel deciding ties.'
            : 'Fills feasible requests in shelter order using the nearest available collection centre.'}</p>
        </div>
        <div className="lab-route-detail">
          <h3><Route size={18} aria-hidden="true"/> {hubName(h)} → {shelterName(s)}</h3>
          <p>{eta === null ? 'Road closed' : eta + ' min travel'} · intake closes at +{scenario.shelters[s].deadline} min</p>
          <div className="lab-inline-actions">
            <button type="button" className="button button-secondary" disabled={!item.variants['closure-' + route] || mode === 'closure-' + route} onClick={() => changeMode('closure-' + route)}>Close road</button>
            <button type="button" className="button button-secondary" disabled={!item.variants['delay-' + route] || mode === 'delay-' + route} onClick={() => changeMode('delay-' + route)}>Add 15 min</button>
          </div>
        </div>
        <div className="lab-assignment" aria-live="polite"><strong>{plan.offers.length} planned {plan.offers.length === 1 ? 'trip' : 'trips'}</strong><span>{eligible(scenario)} eligible volunteers · one 10-blanket trip each</span>
          {plan.uncappedTrips > eligible(scenario) && <span>{plan.uncappedTrips} trips possible with unlimited volunteers. {policy === 'priorityFirst' ? 'Routes are re-optimized for the available drivers.' : 'FCFS stops at the driver limit.'}</span>}
          {mode !== 'baseline' && <span>{change(plan.urgentBlanketsAllocated - originalPlan.urgentBlanketsAllocated)} urgent blankets and {change(plan.estimatedMinutes - originalPlan.estimatedMinutes)} travel min vs original</span>}
        </div>
        <button className="button button-quiet lab-restore" type="button" disabled={mode === 'baseline'} onClick={() => changeMode('baseline')}>Restore original conditions</button>
      </div>
    </section>
    <div className="lab-details-grid">
      <section className="lab-panel"><h2>Supply & demand</h2><p className="lab-caption">Demand coverage for the mapped policy, in request order.</p>
        {scenario.hubs.map((hub, i) => <div className="lab-resource" key={'hub' + i}><div><Warehouse size={16} aria-hidden="true"/><strong>{hubName(i)}</strong></div><span>{hub.stock} stock · {hub.stock - plan.offers.filter(o => o.hub === i).length * 10} remaining</span></div>)}
        {scenario.shelters.map((shelt, i) => <div className="lab-resource shelter-resource" key={i}><div><House size={16} aria-hidden="true"/><strong>{shelterName(i)}</strong><span className={`priority priority-${shelt.priority.toLowerCase()}`}>{shelt.priority.toLowerCase()}</span></div>
          <div className="lab-coverage"><span>{plannedAt(i)} / {shelt.demand} blankets</span><span><Clock3 size={14} aria-hidden="true"/> +{shelt.deadline} min cutoff</span></div><div className="lab-bar-track" aria-hidden="true"><div className="priorityFirst" style={{ width: (shelt.demand ? plannedAt(i) / shelt.demand * 100 : 0) + '%' }}/></div></div>)}
        <details className="lab-volunteers"><summary>Volunteer availability ({eligible(scenario)} eligible)</summary>
          {scenario.volunteers.map((vol, i) => <p key={i}>Volunteer {i + 1} · {vol.available ? 'available' : 'unavailable'} · {vol.capacity} blanket capacity</p>)}
        </details>
      </section>
      <section className="lab-panel"><h2>Policy comparison</h2><p className="lab-caption">Same inputs, same capacity guardrails, two allocation policies.</p><Comparison results={variant.policies}/></section>
    </div>
  </>
}

function Benchmark() {
  const [source, setSource] = useState<'pilot' | 'seeded' | 'order'>('seeded')
  const [mode, setMode] = useState<'baseline' | 'scripted'>('baseline')
  const sample = source === 'seeded' ? seeded[mode] : null
  const order = dataset.requestOrderSensitivity
  const metrics = source === 'order' ? order.totals : sample?.totals ?? dataset.totals[mode]
  const pilot = source === 'order' ? order.outcomes : dataset.outcomes[mode]
  const urgent = sample?.vsFcfs.urgentBlanketsAllocated
  const travel = sample?.vsFcfs.estimatedMinutes
  const title = sample ? `Across ${seeded.count} seeded scenarios`
    : source === 'order' ? `Across ${order.trials} order trials` : `Across ${dataset.validation.accepted} pilot scenarios`

  return <section className="lab-panel lab-benchmark" aria-label="Offline benchmark">
    <div className="lab-section-header">
      <div><h2 aria-live="polite">{title}</h2><p className="lab-caption">Priority first vs first come, first served · proposed allocations</p></div>
      <div className="lab-policy" role="group" aria-label="Benchmark dataset">
        <button type="button" aria-pressed={source === 'seeded'} onClick={() => setSource('seeded')}>Seeded evaluation <small>500 scenarios</small></button>
        <button type="button" aria-pressed={source === 'pilot'} onClick={() => setSource('pilot')}>Adaption pilot <small>61 accepted</small></button>
        <button type="button" aria-pressed={source === 'order'} onClick={() => setSource('order')}>Request order <small>366 derived trials</small></button>
      </div>
      {source !== 'order' && <div className="lab-policy" role="group" aria-label="Aggregate conditions">
        <button type="button" aria-pressed={mode === 'baseline'} onClick={() => setMode('baseline')}>Original</button>
        <button type="button" aria-pressed={mode === 'scripted'} onClick={() => setMode('scripted')}>Disrupted</button>
      </div>}
    </div>
    <p className="lab-quality-note">{sample
      ? <>Deterministic synthetic inputs · seed {seeded.seed}. Every arrival order appears 83 or 84 times, across five stock levels. {mode === 'scripted' && 'The same cases include 100 unchanged controls.'}</>
      : source === 'order' ? '366 derived request-order trials from 61 accepted Adaption inputs (six permutations each). Stock, roads and volunteers are reused.'
      : <>Adaption generated 100 fictional inputs, of which 61 were valid and 39 rejected. {dataset.validation.coverage.prioritySortedRequestCases} accepted inputs already follow priority order.</>}</p>
    <Comparison results={metrics} aggregate/>
    <div className="lab-outcomes" role="group" aria-labelledby="urgent-outcomes">
      <h3 id="urgent-outcomes">Urgent blankets by {source === 'order' ? 'trial' : 'scenario'}</h3>
      <span><strong>{urgent?.wins ?? pilot.priorityHigher}</strong> priority higher</span>
      <span><strong>{urgent?.ties ?? pilot.equal}</strong> equal</span>
      <span><strong>{urgent?.losses ?? pilot.fcfsHigher}</strong> FCFS higher</span>
    </div>
    {sample && travel && <div className="lab-caption" aria-live="polite">
      <p>Priority used fewer travel minutes in {travel.wins} cases, the same in {travel.ties} and more in {travel.losses}. Trip counts can differ.</p>
      <p><strong>Volunteer-constrained optimization.</strong> Planning with volunteer limits saved {number(sample.legacyMinutes - metrics.priorityFirst.estimatedMinutes)} minutes across {sample.vsLegacyCap.estimatedMinutes.wins} cases compared with cutting the plan short. {sample.vsLegacyCap.urgentBlanketsAllocated.ties === seeded.count && sample.vsLegacyCap.totalBlanketsAllocated.ties === seeded.count && 'Urgent and total allocations stayed the same.'}</p>
    </div>}
  </section>
}

export function ScenarioLab() {
  const [filter, setFilter] = useState('all')
  const [selected, setSelected] = useState(dataset.cases[0]?.id ?? '')
  const cases = dataset.cases.filter(item => filter === 'all' || item.scenario.disruption.type === filter)
  const item = cases.find(c => c.id === selected) ?? cases[0]
  const index = cases.findIndex(c => c.id === item?.id)
  return <div className="lab-shell">
    <header className="lab-header"><LabBrand/><div><span className="lab-offline"><i/> Synthetic · offline</span><a href="./" className="lab-exit"><ArrowLeft size={17} aria-hidden="true"/> WarmRelay</a></div></header>
    <main className="lab-main">
      <div className="lab-heading"><div><h1>Scenario Lab</h1><p>Compare allocation policies, then explore how disruptions change a feasible dispatch.</p></div></div>
      <Benchmark/>
      <div className="lab-experiment-heading"><div><h2>Interactive Adaption scenarios</h2><p className="lab-caption">61 accepted of 100 generated inputs · change roads, supplies or volunteer availability.</p></div></div>
      <div className="lab-selector">
        <div className="lab-field"><label htmlFor="lab-filter">Disruption type</label><select id="lab-filter" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All scenarios</option>
          {Object.entries(dataset.validation.disruptionCounts).sort().map(([type, count]) => <option key={type} value={type}>{type} ({count})</option>)}</select></div>
        <div className="lab-field lab-scenario-picker"><label htmlFor="lab-case">Scenario {item ? index + 1 : 0} of {cases.length}</label><select id="lab-case" value={item?.id ?? ''} onChange={event => setSelected(event.target.value)}>
          {cases.map(c => <option key={c.id} value={c.id}>{c.scenario.name}</option>)}</select></div>
        <div className="lab-pagination"><button type="button" aria-label="Previous scenario" disabled={index <= 0} onClick={() => setSelected(cases[index - 1].id)}><ChevronLeft/></button><button type="button" aria-label="Next scenario" disabled={index < 0 || index >= cases.length - 1} onClick={() => setSelected(cases[index + 1].id)}><ChevronRight/></button></div>
      </div>
      {item ? <Experiment key={item.id} item={item}/> : <p role="status">No validated scenarios match this filter.</p>}
      <section className="lab-panel lab-method"><h2>Method & limitations</h2><div className="lab-method-grid"><div><h3>Scenario inputs</h3><p>{dataset.provenance.provider} supplied the interactive pilot. A separate seeded generator produced the evaluation set. Schema and operational duplicates were checked before evaluation. No generated allocation answers are used.</p></div><div><h3>Bounded evaluation</h3><p>Two centres, three shelters, one ten-blanket trip per pair. Six routes mean at most 64 subsets. Each available volunteer carrying 10 or more blankets can cover one trip. Priority optimizes within that limit. FCFS stops when volunteers run out.</p></div><div><h3>Offline research</h3><p>Disruptions are independent changes before dispatch. Cancellation models a volunteer withdrawing before pickup. No AWS calls, live deliveries or claims. Fictional outcomes do not estimate real-world impact.</p></div></div>
        <details><summary>Pilot provenance and validation <ArrowRight size={16} aria-hidden="true"/></summary><p>{dataset.provenance.name} · {dataset.provenance.requestedRows} requested rows · {dataset.provenance.estimatedCredits} estimated credits.</p><p>Schema v{dataset.schemaVersion} · SHA-256 <code>{dataset.validation.sourceSha256}</code></p>{dataset.validation.rejected.length > 0 && <ul>{dataset.validation.rejected.map(row => <li key={row.row}>Row {row.row}: {row.reason}</li>)}</ul>}</details>
      </section>
    </main>
    <footer className="lab-footer">WarmRelay Scenario Lab · Reproducible synthetic logistics research</footer>
  </div>
}
