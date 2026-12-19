import { ArrowLeft, ArrowRight, Check, CircleAlert, FlaskConical, Home, LoaderCircle, Package, RotateCcw, ShieldCheck, Truck, Warehouse, Zap } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Coordinator, Volunteer } from '../Dashboards'
import { fixtureAccounts } from '../fixture'
import type { FixtureAccount } from '../fixture'
import type { Board, Run } from '../relay'
import { Brand, statusLabel } from '../ui'
import { counts, useGuidedDemo } from './useGuidedDemo'
import type { RaceResult, Snapshots, Stage } from './useGuidedDemo'
import './guide.css'

const steps: { id: Stage; short: string; title: string; description: string; action: string }[] = [
  { id: 'shortage', short: 'Shortage', title: 'A cold night. Too few blankets.', description: 'North Night Shelter needs winter relief urgently. Two collection centres hold supplies, but only one can dispatch a full ten-blanket load.', action: 'See the recommendation' },
  { id: 'recommendation', short: 'Allocate', title: 'Send warmth where it matters most.', description: 'Compare the fixture’s priority-first recommendation with the existing first-come, first-served baseline.', action: 'Publish delivery offer' },
  { id: 'published', short: 'Publish', title: 'One offer, ready to claim.', description: 'The coordinator has published the suggested delivery. The available stock remains unchanged until a volunteer successfully claims it.', action: 'Prepare competing claims' },
  { id: 'race', short: 'Race', title: 'Two volunteers. One assignment.', description: 'Both volunteers have the same open delivery and version. Trigger their requests together to observe the local transaction race.', action: 'Race both volunteers' },
  { id: 'conflict', short: 'Resolve', title: 'Only one claim is accepted.', description: 'The fixture serialized both claims. Cancel the accepted assignment before pickup so the supplies become available again.', action: 'Cancel winning claim' },
  { id: 'restored', short: 'Restore', title: 'Restore supplies and reopen demand.', description: 'The cancelled run has released its reservation. The coordinator can publish the newly eligible replacement.', action: 'Publish replacement' },
  { id: 'replacement', short: 'Deliver', title: 'A second volunteer finishes the relay.', description: 'Claim the replacement, confirm collection, and confirm shelter handoff. Each action updates the same fixture and its run version.', action: 'Claim replacement' },
  { id: 'complete', short: 'Impact', title: 'The urgent delivery is complete.', description: 'Review the final inventory and shelter counters. The cancelled run and successful replacement remain in the history.', action: 'Run the walkthrough again' },
]

const roleName = (id: FixtureAccount) => fixtureAccounts.find(account => account.id === id)!.label

function RunSummary({ run }: { run: Run }) {
  return <div className="guide-run-summary">
    <div className="guide-run-top"><span className={`status status-${run.status.toLowerCase()}`}>{statusLabel[run.status]}</span><span>Version {run.version}</span></div>
    <div className="guide-run-route"><Warehouse size={19} aria-hidden="true"/><strong>{run.hub.name}</strong><ArrowRight size={17} aria-hidden="true"/><Home size={19} aria-hidden="true"/><strong>{run.shelter.name}</strong></div>
    <div className="guide-run-quantity"><Package size={17} aria-hidden="true"/> {run.quantity} blankets <span>·</span> {run.estimatedMinutes} min estimated travel</div>
  </div>
}

function ClaimRace({ snapshots, race, busy }: { snapshots: Snapshots; race: RaceResult | null; busy: boolean }) {
  return <div className="guide-claims" aria-label="Claim race results">
    {(['vol-01', 'vol-02'] as const).map(id => {
      const run = snapshots[id].board.runs.find(item => item.id === race?.runId) ?? snapshots[id].board.runs.find(item => item.status === 'OPEN')
      const won = race?.winner === id
      const lost = race?.loser === id
      const version = race?.attemptedVersion ?? run?.version
      return <article key={id} className={`guide-claim ${won ? 'guide-claim-won' : lost ? 'guide-claim-lost' : ''}`}>
        <div className="guide-claim-person"><span className="guide-avatar">{id === 'vol-01' ? 'V1' : 'V2'}</span><div><strong>{roleName(id)}</strong><small>Claim request · version {version ?? '—'}</small></div></div>
        {won ? <div className="guide-claim-result"><Check size={21} aria-hidden="true"/><div><strong>Claim accepted</strong><small>Reservation recorded · version {run?.version}</small></div></div>
          : lost ? <div className="guide-claim-result"><CircleAlert size={21} aria-hidden="true"/><div><strong>Claim rejected</strong><small>{race!.status} {race!.code}</small></div></div>
          : <div className="guide-claim-result">{busy ? <LoaderCircle size={20} className="spinner" aria-hidden="true"/> : <Zap size={20} aria-hidden="true"/>}<span>{busy ? 'Submitting claim…' : 'Ready to claim'}</span></div>}
      </article>
    })}
    <p className="guide-evidence-note">{race ? 'The loser has no assigned run. Both outcomes came from the same local IndexedDB fixture.' : 'Independent operation UUIDs · same delivery · same expected version'}</p>
  </div>
}

function Evidence({ stage, board, snapshots, race, initial, busy }: {
  stage: Stage; board: Board; snapshots: Snapshots; race: RaceResult | null; initial: ReturnType<typeof counts>; busy: boolean
}) {
  const current = counts(board)
  const run = board.runs.at(-1)
  const cancelled = board.runs.find(item => item.status === 'CANCELLED')
  if (stage === 'shortage') {
    const max = Math.max(current.available, current.unallocated, 1)
    return <div className="guide-shortage">
      <p className="guide-evidence-label"><CircleAlert size={17} aria-hidden="true"/> Critical winter relief shortage</p>
      <div className="guide-shortage-number"><strong>{current.criticalDemand}</strong><span>blankets needed at North Night Shelter</span></div>
      {[{ label: 'Total shelter demand', value: current.unallocated }, { label: 'Available supply', value: current.available }].map((item, i) => <div key={item.label} className="guide-supply-row">
        <div><span>{item.label}</span><b>{item.value}</b></div><div className="guide-supply-track" aria-hidden="true"><i className={i === 0 ? 'guide-demand-fill' : 'guide-stock-fill'} style={{ width: item.value / max * 100 + '%' }}/></div>
      </div>)}
      <p className="guide-evidence-note">{Math.max(0, current.unallocated - current.available)} blanket aggregate shortage · {board.hubs.filter(hub => hub.available > 0 && hub.available < 10).length} centre below a full load</p>
    </div>
  }
  if (stage === 'recommendation' && board.comparison) {
    const { priorityFirst, firstComeFirstServed } = board.comparison
    return <div className="guide-compare">
      <p className="guide-evidence-label">Original fixture allocation baseline</p>
      <div className="guide-compare-row">
        <div className="guide-policy-priority"><span>Priority first</span><strong>{priorityFirst.urgentBlanketsAllocated}</strong><small>urgent blankets · {priorityFirst.estimatedMinutes} min</small></div>
        <div className="guide-policy-fcfs"><span>First come, first served</span><strong>{firstComeFirstServed.urgentBlanketsAllocated}</strong><small>urgent blankets · {firstComeFirstServed.estimatedMinutes} min</small></div>
      </div>
      <p className="guide-evidence-note">{priorityFirst.urgentBlanketsAllocated - firstComeFirstServed.urgentBlanketsAllocated} more urgent blankets proposed, with {priorityFirst.estimatedMinutes - firstComeFirstServed.estimatedMinutes} additional estimated travel minutes.</p>
    </div>
  }
  if (stage === 'race' || stage === 'conflict') return <ClaimRace snapshots={snapshots} race={stage === 'conflict' ? race : null} busy={busy}/>
  if (stage === 'restored' && cancelled) return <div className="guide-restoration">
    <p className="guide-evidence-label"><RotateCcw size={17} aria-hidden="true"/> Reservation released</p>
    <div className="guide-restore-counts"><div><strong>{cancelled.quantity}</strong><span>blankets restored to stock</span></div><div><strong>{current.criticalDemand}</strong><span>critical demand reopened</span></div></div>
    <RunSummary run={cancelled}/>
    <p className="guide-evidence-note">{board.recommendation ? 'Replacement recommendation available.' : 'No eligible recommendation.'}</p>
  </div>
  if (stage === 'complete') {
    const conserved = current.inventory === initial.inventory && current.demand === initial.demand
    return <div className="guide-final">
      <p className="guide-evidence-label"><ShieldCheck size={19} aria-hidden="true"/> Conservation check</p>
      <div className="guide-final-result"><strong>{current.criticalDelivered}/{initial.criticalDemand}</strong><span>critical blankets delivered</span></div>
      <dl className="guide-final-ledger">
        <div><dt>Available + reserved + in transit + delivered</dt><dd>{current.available} + {current.reserved} + {current.inTransit} + {current.delivered} = {current.inventory}</dd></div>
        <div><dt>Unmet + incoming + delivered demand</dt><dd>{current.unallocated} + {current.incoming} + {current.delivered} = {current.demand}</dd></div>
      </dl>
      <p className={`guide-conserved ${conserved ? '' : 'guide-conservation-warning'}`}>{conserved ? <Check size={18} aria-hidden="true"/> : <CircleAlert size={18} aria-hidden="true"/>}{conserved ? `All ${initial.inventory} blankets and ${initial.demand} requested blankets accounted for.` : 'Conservation check failed.'}</p>
    </div>
  }
  if (run) return <div className="guide-delivery-evidence">
    <RunSummary run={run}/>
    {stage === 'published' && <p className="guide-evidence-note">Both volunteer views can now see this open offer. Reserved stock remains {current.reserved}.</p>}
    {stage === 'replacement' && <ol className="guide-handoff" aria-label="Replacement progress">
      {(['OPEN', 'CLAIMED', 'IN_TRANSIT', 'DELIVERED'] as const).map((status, index, statuses) => {
        const position = statuses.indexOf(run.status as typeof status)
        return <li key={status} className={index <= position ? 'guide-handoff-done' : ''} aria-current={index === position ? 'step' : undefined}><span>{index < position ? <Check size={14} aria-hidden="true"/> : index + 1}</span>{statusLabel[status]}</li>
      })}
    </ol>}
  </div>
  return null
}

function replacementAction(run: Run | undefined) {
  if (run?.status === 'CLAIMED') return 'Confirm pickup'
  if (run?.status === 'IN_TRANSIT') return 'Confirm delivery'
  return 'Claim replacement'
}

export function GuidedDemo() {
  const { state, role, setRole, busy, pending, resetPending, error, advance, restart } = useGuidedDemo()
  const stepIndex = state ? steps.findIndex(step => step.id === state.stage) : 0
  const step = steps[stepIndex]
  const board = state?.snapshots['coord-01'].board
  const roleBoard = state?.snapshots[role].board
  const metrics = board ? counts(board) : null
  const label = resetPending ? 'Retry restart' : pending ? 'Retry action' : error && !state ? 'Try again' : step.id === 'replacement' ? replacementAction(board?.runs.at(-1)) : step.action
  const stageHeading = useRef<HTMLHeadingElement>(null)
  const previousStage = useRef<Stage | null>(null)

  useEffect(() => {
    if (state && previousStage.current && previousStage.current !== state.stage) {
      stageHeading.current?.focus({ preventScroll: true })
      stageHeading.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    }
    if (state) previousStage.current = state.stage
  }, [state])

  return <div className="guide-shell">
    <header className="guide-topbar"><Brand/><span className="guide-mode"><FlaskConical size={16} aria-hidden="true"/> Local synthetic fixture</span><a href="./" className="guide-exit"><ArrowLeft size={17} aria-hidden="true"/> <span>WarmRelay</span></a></header>
    <main className="guide-main" id="guide-main">
      <div className="guide-heading"><div><p className="guide-overline">Independent judge walkthrough</p><h1>Follow one blanket relay.</h1><p>Explore the complete relief workflow with three fictional accounts in an isolated browser sandbox.</p></div>
        <button type="button" className="button button-secondary guide-restart" disabled={busy || !state} onClick={restart}><RotateCcw size={16} aria-hidden="true"/> Restart</button></div>
      <div className="guide-source-note"><ShieldCheck size={17} aria-hidden="true"/> Guided demo · an isolated local scenario. For shared inventory and genuine AWS operations, use the team sign-in.</div>
      <ol className="guide-steps" aria-label="Walkthrough progress">
        {steps.map((item, index) => <li key={item.id} className={index === stepIndex ? 'guide-step-active' : index < stepIndex ? 'guide-step-done' : ''} aria-current={index === stepIndex ? 'step' : undefined}>
          <span className="guide-step-dot">{index < stepIndex ? <Check size={15} aria-hidden="true"/> : index + 1}</span><span>{item.short}</span></li>)}
      </ol>
      {error && <div className="feedback error" role="alert"><CircleAlert size={19} aria-hidden="true"/><div><strong>Could not complete this step</strong><p>{error}</p></div>{!state && <button className="button button-secondary" onClick={advance} disabled={busy}>Try again</button>}</div>}
      {state && board && metrics && roleBoard ? <>
        <section className="guide-stage" aria-labelledby="guide-stage-title">
          <div className="guide-stage-copy">
            <span className="guide-stage-index">Step {stepIndex + 1} of {steps.length}</span>
            <h2 id="guide-stage-title" ref={stageHeading} tabIndex={-1} key={step.id}>{step.title}</h2>
            <p>{step.description}</p>
          </div>
          <div className="guide-stage-evidence" key={step.id} aria-live="polite">
            <Evidence stage={step.id} board={board} snapshots={state.snapshots} race={state.race} initial={state.initial} busy={busy}/>
          </div>
          <div className="guide-stage-actions">
            <button type="button" className="button guide-next" onClick={advance} disabled={busy}>
              {busy ? <LoaderCircle size={20} className="spinner" aria-hidden="true"/> : step.id === 'complete' ? <RotateCcw size={18} aria-hidden="true"/> : <ArrowRight size={19} aria-hidden="true"/>}
              {busy ? 'Updating fixture…' : label}
            </button>
            {step.id === 'complete' && <a href="?lab=1" className="guide-board-jump">Explore the 500-scenario benchmark <ArrowRight size={14} aria-hidden="true"/></a>}
            <a href="#guide-view-title" className="guide-board-jump">View {roleName(role).toLowerCase()} board <ArrowRight size={14} aria-hidden="true"/></a>
          </div>
        </section>
        <dl className="guide-ledger" aria-label="Current inventory ledger">
          {([['Available stock', metrics.available, Warehouse], ['Reserved stock', metrics.reserved, Package], ['In transit', metrics.inTransit, Truck], ['Delivered', metrics.delivered, Home]] as const).map(([name, value, Icon]) =>
            <div key={name}><dt><Icon size={18} aria-hidden="true"/>{name}</dt><dd key={value}>{value}</dd></div>)}
        </dl>
        <section className="guide-workspace" aria-labelledby="guide-view-title">
          <div className="guide-workspace-heading"><div><h2 id="guide-view-title">Explore the fixture board</h2><p>Switch accounts at any step. Use the guided action above to advance the scenario.</p></div>
            <div className="guide-roles" role="group" aria-label="Sandbox role view">
              {fixtureAccounts.map(account => <button type="button" key={account.id} aria-pressed={role === account.id} onClick={() => setRole(account.id)}>{account.label}</button>)}
            </div></div>
          <div className="guide-board" key={role} aria-label={`${roleName(role)} fixture view`}>
            <div className="guide-role-title"><span className="guide-role-avatar">{role === 'coord-01' ? 'C' : role === 'vol-01' ? 'V1' : 'V2'}</span><div><h3>{roleName(role)} view</h3><span>{roleBoard.viewer.userId} · Guided sandbox</span></div></div>
            {role === 'coord-01' ? <Coordinator board={roleBoard} fixture busy={null} pending={null} disabled/>
              : <Volunteer board={roleBoard} busy={null} pending={null} disabled/>}
          </div>
          <a className="guide-back-to-step" href="#guide-stage-title"><ArrowLeft size={17} aria-hidden="true"/> Return to the guided step</a>
        </section>
      </> : busy && <div className="loading" role="status"><LoaderCircle size={21} className="spinner" aria-hidden="true"/> Opening a fresh local fixture…</div>}
    </main>
  </div>
}
