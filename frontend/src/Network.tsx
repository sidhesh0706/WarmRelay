import { useState } from 'react'
import { ArrowRight, Clock3, House, Package, Truck, Warehouse, X } from 'lucide-react'
import type { Board, Operation, Run } from './relay'
import { publishOperation } from './relay'
import { IntakeTime, Route, statusLabel, Timeline } from './ui'

// Illustrative contours only. All route geometry below comes from the current board.
function Terrain() {
  return <svg className="terrain" viewBox="0 0 800 480" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
        <path d="M40 0H0V40" fill="none" stroke="#88aecc" opacity=".12"/>
      </pattern>
      <path id="contour" d="M-205 -62Q-138 -164 -47 -105T114 -83Q217 -58 172 57T23 128Q-38 82 -109 94T-205 -62Z"/>
    </defs>
    <rect width="800" height="480" fill="url(#grid)"/>
    <g fill="none" stroke="#6494ac" opacity=".25">
      {['translate(55 90) rotate(-30)','translate(734 370) rotate(48)','translate(230 570) rotate(-22)','translate(610 -120) rotate(12)'].map(transform =>
        <g key={transform} transform={transform}>{Array.from({ length:12 }, (_, i) =>
          <use key={i} href="#contour" transform={`scale(${.37+i*.115})`} />)}</g>)}
    </g>
    <path d="M493 -20C325 73 571 133 419 216S452 378 301 510" stroke="#264860" strokeWidth="14" fill="none"/>
    <path d="M493 -20C325 73 571 133 419 216S452 378 301 510" stroke="#335971" strokeWidth="6" fill="none"/>
  </svg>
}

type Point = { x: number; y: number }
function position(index: number, count: number, hub: boolean): Point {
  return { x: hub ? 22 : 78, y: count < 2 ? 50 : 50 + (index / (count - 1) - .5) * (hub ? 36 : 56) }
}

function road(a: Point, b: Point) {
  return `M${a.x} ${a.y} C50 ${a.y},50 ${b.y},${b.x} ${b.y}`
}

interface Props {
  board: Board
  disabled: boolean
  publishing: boolean
  submit?: (operation: Operation) => void
}

export function Network({ board, disabled, publishing, submit }: Props) {
  const { hubs, shelters, recommendation, runs } = board
  const [selected, select] = useState('')
  const [routeId, focusRoute] = useState('')
  const active = runs.filter(run => run.status !== 'CANCELLED' && run.status !== 'DELIVERED')
  const last = runs.at(-1)
  const current = active.find(run => run.id === routeId) ?? (recommendation ? undefined : active[0] ?? last)
  const plan = current ?? recommendation
  const hubId = current?.hub.id ?? recommendation?.hubId
  const shelterId = current?.shelter.id ?? recommendation?.shelterId
  const hub = hubs.find(item => item.id === hubId)
  const shelter = shelters.find(item => item.id === shelterId)
  const places = [...hubs, ...shelters]
  const point = (id: string) => {
    const index = hubs.findIndex(place => place.id === id)
    return index >= 0 ? position(index, hubs.length, true)
      : position(shelters.findIndex(place => place.id === id), shelters.length, false)
  }
  const detail = places.find(item => item.id === selected)
  const cancelled = [...runs].reverse().find(run => run.status === 'CANCELLED')
  const recovery = cancelled && runs.indexOf(cancelled) < runs.length - 1
  const title = current ? statusLabel[current.status] : cancelled ? 'Replacement offer' : 'Recommended dispatch'

  function choose(run?: Run) {
    select('')
    focusRoute(run?.id ?? '')
  }

  return <section className="command" aria-label="Dispatch network">
    <div className="map" onKeyDown={event => { if (event.key === 'Escape') select('') }}>
      <Terrain />
      <div className="map-caption">Relief network <span>Route schematic</span></div>
      {plan && <div className="route-key" aria-hidden="true" data-state={current?.status}>{current ? statusLabel[current.status] : 'Proposed route'}</div>}
      <svg className="roads" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {active.filter(run => run !== current).map(run =>
          <path key={run.id} className="other-road" d={road(point(run.hub.id), point(run.shelter.id))} />)}
        {hub && shelter && <g key={(current?.id ?? hub.id + shelter.id) + title} className={'track ' + (current?.status ?? 'planned')}>
          <path className="shadow-road" d={road(point(hub.id), point(shelter.id))} />
          <path className="main-road" d={road(point(hub.id), point(shelter.id))} />
        </g>}
      </svg>
      {places.map(place => {
        const { x, y } = point(place.id)
        const depot = 'available' in place
        const included = place.id === hubId || place.id === shelterId
        const Icon = depot ? Warehouse : House
        return <button key={place.id} type="button" aria-pressed={selected === place.id}
          className={`pin ${included ? 'included' : ''} ${depot ? (place.available < 10 ? 'depot short' : 'depot') : place.priority}`}
          style={{ left: x + '%', top: y + '%' }} onClick={() => select(selected === place.id ? '' : place.id)}>
          <Icon size={18} aria-hidden="true"/>
          <span><b>{place.name.replace(' Collection Point', '').replace(' Shelter', '')}</b>
          <small>{depot ? place.available + ' available' + (place.available < 10 ? ' · low' : '') : place.priority.toLowerCase() + ' · ' + place.unallocated + ' needed'}</small></span>
        </button>
      })}
      {hub && shelter && plan && <span key={title} data-state={current?.status} className="travel" style={{top: (point(hub.id).y + point(shelter.id).y) / 2 + '%'}}>
        <Truck size={15} aria-hidden="true"/>{plan.estimatedMinutes} min
      </span>}
    </div>
    {detail && <div className="map-detail" role="status">
      <div><b>{detail.name}</b><p>{'available' in detail
        ? `${detail.available} available · ${detail.reserved} reserved${detail.available < 10 ? ' · Below one 10-blanket load' : ''}`
        : `${detail.unallocated} needed · ${detail.incoming} incoming · ${detail.delivered} delivered`}</p>
        {'intakeCutoffAt' in detail && <IntakeTime at={detail.intakeCutoffAt}/>}
      </div>
      <button className="icon-button" aria-label="Close location details" onClick={() => select('')}><X size={18}/></button>
    </div>}
    <div className="decision">
      {active.length + Number(Boolean(recommendation)) > 1 && <div className="routes">
        {recommendation && <button aria-pressed={!current} onClick={() => choose()}>Next offer</button>}
        {active.map(run => <button key={run.id} aria-pressed={current === run} onClick={() => choose(run)}>{run.shelter.name}</button>)}
      </div>}
      <h2 aria-live="polite">{plan ? title : 'No eligible recommendation'}</h2>
      {hub && shelter && plan && <>
        <Route hub={hub} shelter={shelter}/>
        <div className="run-meta"><span><Package size={16}/>{plan.quantity} blankets</span><span><Clock3 size={16}/>{plan.estimatedMinutes} min travel</span></div>
      </>}
      {!current && recommendation && hub && shelter ? <>
        <div className="rationale">
          <div><span className={'priority priority-' + shelter.priority.toLowerCase()}>{shelter.priority.toLowerCase()}</span>
            <b>{shelter.unallocated} needed</b></div>
          <p>{recommendation.reason}</p>
          <IntakeTime at={shelter.intakeCutoffAt}/>
        </div>
        {submit && <button className="button publish-button" disabled={disabled} onClick={() => submit(publishOperation(recommendation))}>
          {publishing ? 'Publishing…' : 'Publish offer'}<ArrowRight size={18}/>
        </button>}
      </> : <>
        {!current && <p>Check available stock and outstanding shelter needs below. Refresh to check for new recommendations.</p>}
        {current && <Timeline status={current.status} />}
        {current && <p>{current.status === 'OPEN' ? 'Awaiting a volunteer. Stock is reserved only when a volunteer claims the offer.'
          : current.status === 'CLAIMED' ? `${current.assigneeUserId} has reserved ${current.quantity} blankets for pickup.`
          : current.status === 'IN_TRANSIT' ? `${current.assigneeUserId} collected the blankets. Awaiting shelter handoff.`
          : current.status === 'DELIVERED' ? `${current.assigneeUserId} confirmed delivery of ${current.quantity} blankets.`
          : 'The reservation was released before pickup.'}</p>}
        {current && !recommendation && !active.length && <strong>No eligible recommendation</strong>}
        {current && <a className="run-link" href="#runs">View delivery timeline <ArrowRight size={16}/></a>}
      </>}
    </div>
    {cancelled && <div className="recovery" key={cancelled.id + last?.status} role="status">
      <b>{cancelled.quantity} blankets released</b>
      <span>{cancelled.assigneeUserId} cancelled before pickup. Stock returned to {cancelled.hub.name}. Demand reopened at {cancelled.shelter.name}.</span>
      <strong>{recovery ? 'Next run · ' + statusLabel[last!.status] : recommendation ? 'Replacement ready' : 'Awaiting allocation'}</strong>
    </div>}
  </section>
}
