import { Home, Warehouse, PackageOpen, LockKeyhole, Siren, PackageCheck } from 'lucide-react'
import { Network } from './Network'
import { AllocationEvidence } from './Comparison'
import { actionOperation } from './relay'
import type { Board, Operation, OperationKind, Run } from './relay'
import { Empty, IntakeTime, RunCard, SectionTitle } from './ui'


interface DashboardProps {
  board: Board
  busy: OperationKind | 'reset' | null
  pending: Operation | null
  disabled: boolean
  submit?: (operation: Operation) => void
}

export function Coordinator({ board, busy, disabled, submit, fixture }: DashboardProps & { fixture: boolean }) {
  const { hubs, shelters, runs, comparison } = board
  const available = hubs.reduce((sum, place) => sum + place.available, 0)
  const reserved = hubs.reduce((sum, place) => sum + place.reserved, 0)
  const urgentDemand = shelters.reduce((sum, place) => sum + (place.priority === 'STANDARD' ? 0 : place.unallocated), 0)
  const delivered = shelters.reduce((sum, place) => sum + place.delivered, 0)
  return <>
    <Network board={board} disabled={disabled} publishing={busy === 'PUBLISH'} submit={submit}/>
    <dl className="totals" aria-label="Blanket counts">
      {([
        ['Available stock', available, PackageOpen], ['Reserved stock', reserved, LockKeyhole],
        ['Urgent demand', urgentDemand, Siren], ['Delivered', delivered, PackageCheck],
      ] as const).map(([name, count, Icon]) =>
        <div key={name}><dt><Icon size={17} aria-hidden="true"/>{name}</dt><dd key={count}>{count}</dd></div>)}
    </dl>
    <section id="inventory" className="dashboard-section" aria-labelledby="inventory-title">
      <SectionTitle id="inventory-title" title="Inventory & shelter demand">Blankets by location · critical and high priority count toward urgent demand.</SectionTitle>
      <div className="inventory-grid">
        <div className="surface resource-list">
          <h3><span className="resource-icon"><Warehouse size={19} aria-hidden="true" /></span> Collection points</h3>
          {hubs.map(place => <article key={place.id} className="resource-row">
            <h4>{place.name}</h4>
            <div className={place.available < 10 ? "stock-line low" : "stock-line"}><span style={{width: Math.min(100, place.available * 10) + '%'}}/></div>
            <small>{place.available < 10 ? `${10 - place.available} short of a full load` : 'Full load available'} · 10 blankets per offer</small>
            <dl><div><dt>Available</dt><dd>{place.available}</dd></div><div><dt>Reserved</dt><dd>{place.reserved}</dd></div></dl>
          </article>)}
          {!hubs.length && <Empty>No collection points to display.</Empty>}
        </div>
        <div className="surface resource-list">
          <h3><span className="resource-icon"><Home size={19} aria-hidden="true" /></span> Shelters</h3>
          {shelters.map(place => <article key={place.id} className="resource-row shelter-row">
            <div className="shelter-heading">
              <div><h4>{place.name}</h4><IntakeTime at={place.intakeCutoffAt} /></div>
              <span className={`priority priority-${place.priority.toLowerCase()}`}>{place.priority.toLowerCase()}</span>
            </div>
            <dl>
              <div><dt>Unallocated</dt><dd>{place.unallocated}</dd></div>
              <div><dt>Incoming</dt><dd>{place.incoming}</dd></div>
              <div><dt>Delivered</dt><dd>{place.delivered}</dd></div>
            </dl>
          </article>)}
          {!shelters.length && <Empty>No shelters to display.</Empty>}
        </div>
      </div>
    </section>

    <section id="runs" className="dashboard-section" aria-labelledby="runs-title">
      <SectionTitle id="runs-title" title="Delivery runs">Track offers, reservations, pickup, and completion.</SectionTitle>
      {runs.length ? <div className="run-grid">
        {[...runs].reverse().map(run => <RunCard key={run.id} run={run} disabled={disabled} />)}
      </div> : <Empty>Published delivery offers will appear here.</Empty>}
    </section>
    {comparison && <AllocationEvidence fixture={fixture} comparison={comparison} />}
  </>
}

export function Volunteer({ board, busy, pending, disabled, submit }: DashboardProps) {
  const { runs, viewer } = board
  const offers = runs.filter(run => run.status === 'OPEN')
  const active = runs.filter(run => run.status === 'CLAIMED' || run.status === 'IN_TRANSIT')
  const history = runs.filter(run => run.status === 'DELIVERED' || run.status === 'CANCELLED')
  const cards = (items: Run[]) => <div className="run-grid">
    {[...items].reverse().map(run => <RunCard key={run.id} run={run} volunteerId={viewer.userId}
      busy={busy && pending?.path === `/v1/runs/${encodeURIComponent(run.id)}/actions` ? pending.kind : undefined} disabled={disabled}
      onAction={submit ? action => submit(actionOperation(run, action)) : undefined} />)}
  </div>

  const activeSection = (
    <section id="active" className="dashboard-section" aria-labelledby="active-title">
      <SectionTitle id="active-title" title="Your active deliveries" />
      {active.length ? cards(active) : <Empty>Claim an available offer to start a delivery.</Empty>}
    </section>
  )
  const offersSection = (
    <section id="offers" className="dashboard-section" aria-labelledby="offers-title">
      <SectionTitle id="offers-title" title="Available offers" />
      {offers.length ? cards(offers) : <Empty>No offers are currently available. Check back after a coordinator publishes one.</Empty>}
    </section>
  )

  return <>
    <nav className="volunteer-strip" aria-label="My delivery counts">
      <a href="#offers"><strong>{offers.length}</strong> available</a>
      <a href="#active"><strong>{active.length}</strong> active</a>
      <a href="#history"><strong>{history.filter(run => run.status === 'DELIVERED').length}</strong> delivered</a>
    </nav>
    {!active.length ? <>{offersSection}{activeSection}</> : <>{activeSection}{offersSection}</>}
    <section id="history" className="dashboard-section" aria-labelledby="history-title">
      <SectionTitle id="history-title" title="Your delivery history" />
      {history.length ? cards(history) : <Empty>Completed and cancelled runs will appear here.</Empty>}
    </section>
  </>
}
