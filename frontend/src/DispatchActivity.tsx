import { ArrowRight, History, ShieldCheck, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Dispatch, Entry } from './activity'
import './activity.css'

function Change({ pair }: { pair: [Dispatch, Dispatch] }) {
  return <div className="dispatch-change">
    {pair.map(({ label, destination, detail }, i) => <div key={label}>
      {i === 1 && <ArrowRight size={22} aria-hidden="true"/>}
      <small>{label}</small><strong>{destination}</strong><span>{detail}</span>
    </div>)}
  </div>
}

type Observation = Entry & { at: Date }

export function DispatchActivity({ items }: { items: Observation[] }) {
  const [expanded, setExpanded] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const edit = items.find(item => item.comparison)
  useEffect(() => {
    if (edit && panel.current) {
      panel.current.focus({ preventScroll: true })
      panel.current.scrollIntoView({ block: 'start' })
    }
  }, [edit])
  return <section ref={panel} tabIndex={-1} className="dispatch-log surface" aria-labelledby="dispatch-heading">
    <div className="dispatch-heading"><History size={19} aria-hidden="true"/><h2 id="dispatch-heading">Dispatch activity</h2>
      <span>This view · newest first</span></div>
    <div className="sr-only" role="status">{items[0] && !items[0].announced && items[0].title + '. ' + items[0].detail}</div>
    {!items.length && <p>Changes will appear here as this board refreshes.</p>}
    <ol id="dispatch-events">
      {(expanded ? items : items.slice(0, 3)).map(({ title, detail, comparison, at }, i) =>
        <li key={at.getTime() + '-' + (items.length - i)}>
          <time dateTime={at.toISOString()}>{at.toLocaleTimeString()}</time>
          <div><strong>{title}</strong>{comparison && (expanded || items.length <= 3 || comparison === edit?.comparison) && <Change pair={comparison}/>}<p>{detail}</p></div>
        </li>)}
    </ol>
    {items.length > 3 && <button className="button button-quiet" aria-controls="dispatch-events" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? 'Show latest three' : 'Show all ' + items.length + ' observations'}</button>}
    {items.length > 0 && <small>Local observation times · last 30 changes and responses. The board may have advanced since an edit.</small>}
  </section>
}

// Sanitized recorded trials, docs/adaptive-demand-verification.md. Neither path sends a request.
export function RaceEvidence() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [claim, setClaim] = useState(false)
  return <>
    <button className="race-entry" onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
      <ShieldCheck size={18} aria-hidden="true"/>What if demand changes mid-claim?</button>
    <dialog ref={dialog} className="race-proof" aria-labelledby="race-title">
      <div className="race-top"><span>Recorded AWS trials · 19 Dec 2026</span>
        <button className="icon-button" aria-label="Close evidence" onClick={() => dialog.current?.close()}><X size={21}/></button></div>
      <h2 id="race-title">One offer. Two possible outcomes.</h2>
      <p>North no longer needs its 10 blankets. A coordinator reduces demand to zero just as a volunteer claims the offer. Which request commits first?</p>
      <div role="group" aria-label="First committed request" className="race-switch">
        <button aria-pressed={!claim} onClick={() => setClaim(false)}>Demand edit first</button>
        <button aria-pressed={claim} onClick={() => setClaim(true)}>Claim first</button>
      </div>
      <div aria-live="polite" aria-atomic="true">
        <Change key={String(claim)} pair={[
          { label: 'Before · open offer', destination: 'North', detail: '16 available · 0 reserved' },
          claim ? { label: 'After · protected trip', destination: 'North', detail: '6 available · 10 reserved' }
            : { label: 'After · proposed route', destination: 'East', detail: '16 available · 0 reserved' },
        ]}/>
        <ol>
          <li><strong>200 · {claim ? 'Claim accepted' : 'Demand updated'}</strong>
            <p>{claim ? 'Ten blankets are reserved for North. No new route is proposed.' : 'North now needs zero, so its offer is withdrawn. East is next in line.'}</p></li>
          <li><strong>409 · {claim ? 'Delivery protected' : 'Stale claim rejected'}</strong>
            <p>{claim ? 'The edit would leave fewer blankets requested than are already incoming.' : 'The old offer cannot be claimed. No stock moves until a new offer is published and claimed.'}</p></li>
        </ol>
        <small>HTTP results matched DynamoDB · 2 committed writes per trial (publish + winner) · {claim ? '12:43:28–29' : '12:44:18–19'} UTC</small>
      </div>
      <p className="race-note">Sanitized synthetic trials. Switching outcomes only changes this view. <a href="https://github.com/sidhesh0706/WarmRelay/blob/d4b586d/docs/adaptive-demand-verification.md#live-contention" target="_blank" rel="noopener noreferrer">Read verification report ↗</a></p>
    </dialog>
  </>
}
