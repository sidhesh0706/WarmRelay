import { useState } from 'react'
import { ArrowRight, Clock3, House, Package, Truck, Warehouse, X } from 'lucide-react'
import type { Board, Operation, Run } from './relay'
import { publishOperation } from './relay'
import { Route, statusLabel } from './ui'
import { Winter } from './Winter'

type Point = { x: number; y: number }
function position(index: number, count: number, hub: boolean): Point {
  return { x: hub ? 22 : 78, y: count < 2 ? 50 : 50 + (index / (count - 1) - .5) * (hub ? 41 : 64) }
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
    <div className="map">
      <Winter />
      <div className="map-caption">Relief network <span>Route schematic</span></div>
      <svg className="roads" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {active.filter(run => run !== current).map(run =>
          <path key={run.id} className="other-road" d={road(point(run.hub.id), point(run.shelter.id))} />)}
        {hub && shelter && <g key={(current?.id ?? hub.id + shelter.id) + title} className={'track ' + (current?.status ?? 'planned')}>
          <path className="shadow-road" d={road(point(hub.id), point(shelter.id))} />
          <path className="main-road" pathLength="100" d={road(point(hub.id), point(shelter.id))} />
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
      {hub && shelter && plan && <span key={title} className="travel" style={{top: (point(hub.id).y + point(shelter.id).y) / 2 + '%'}}>
        <Truck size={15} aria-hidden="true"/>{plan.estimatedMinutes} min
      </span>}
      {detail && <div className="map-detail" role="status">
        <div><b>{detail.name}</b><p>{'available' in detail
          ? `${detail.available} available · ${detail.reserved} reserved${detail.available < 10 ? ' · Below one 10-blanket load' : ''}`
          : `${detail.unallocated} needed · ${detail.incoming} incoming · ${detail.delivered} delivered`}</p></div>
        <button className="icon-button" aria-label="Close location details" onClick={() => select('')}><X size={18}/></button>
      </div>}
    </div>
    <div className="decision">
      {active.length + Number(Boolean(recommendation)) > 1 && <div className="routes">
        {recommendation && <button aria-pressed={!current} onClick={() => choose()}>Next offer</button>}
        {active.map(run => <button key={run.id} aria-pressed={current === run} onClick={() => choose(run)}>{run.shelter.name}</button>)}
      </div>}
      <h2 key={title}>{plan ? title : 'No eligible recommendation'}</h2>
      {hub && shelter && plan && <>
        <Route hub={hub} shelter={shelter}/>
        <div className="run-meta"><span><Package size={16}/>{plan.quantity} blankets</span><span><Clock3 size={16}/>{plan.estimatedMinutes} min travel</span></div>
      </>}
      {!current && recommendation && hub && shelter ? <>
        <p><strong>{shelter.priority.toLowerCase()} priority. </strong>{recommendation.reason}</p>
        {submit && <button className="button publish-button" disabled={disabled} onClick={() => submit(publishOperation(recommendation))}>
          {publishing ? 'Publishing…' : 'Publish offer'}<ArrowRight size={18}/>
        </button>}
      </> : <>
        {current && <p>{current.status === 'OPEN' ? 'Awaiting a volunteer. Stock stays available until a claim succeeds.'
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
      <span>{cancelled.assigneeUserId} cancelled before pickup. Stock and demand were restored.</span>
      <strong>{recovery ? 'Next run · ' + statusLabel[last!.status] : recommendation ? 'Replacement ready' : 'Awaiting allocation'}</strong>
    </div>}
  </section>
}
