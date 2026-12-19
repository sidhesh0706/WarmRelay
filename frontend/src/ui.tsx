import { Truck, Hand, ArrowRight, Check, CircleAlert, Clock3, LoaderCircle, MapPin, Package, Flame, Warehouse, X } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { operationLabels } from './relay'
import type { Action, OperationKind, Place, Run, RunStatus } from './relay'
import type { Notice } from './useBoard'

export function Brand() {
  return <div className="brand">
    <span className="brand-mark"><Flame size={21} aria-hidden="true" /></span>
    <span>Warm<span className="brand-accent">Relay</span></span>
  </div>
}

export function SourceBadge({ fixture }: { fixture: boolean }) {
  return <span className={fixture ? 'source-badge source-fixture' : 'source-badge source-live'}>
    <span aria-hidden="true" />{fixture ? 'Local sandbox' : 'AWS backend'}
  </span>
}

export function SectionTitle({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return <div className="section-title"><h2 id={id}>{title}</h2>{children && <p>{children}</p>}</div>
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty"><Package size={20} aria-hidden="true" /><p>{children}</p></div>
}

export function Feedback({ notice, dismiss }: { notice: Notice; dismiss: () => void }) {
  return <div className={`feedback ${notice.tone}`} role={notice.tone === 'success' ? 'status' : 'alert'}>
    {notice.tone === 'success' ? <Check size={19} aria-hidden="true" /> : <CircleAlert size={19} aria-hidden="true" />}
    <div><strong>{notice.title}</strong>{notice.detail && <p>{notice.detail}</p>}</div>
    {notice.claimConflict && <a className="other-offers" href="#offers" onClick={dismiss}>View offers <ArrowRight size={16}/></a>}
    <button type="button" className="icon-button" onClick={dismiss} aria-label="Dismiss notification"><X size={17} aria-hidden="true" /></button>
  </div>
}

export function Route({ hub, shelter }: { hub: Place; shelter: Place }) {
  return <div className="route">
    <div><Warehouse size={17} aria-hidden="true" /><span><small>Collection</small><strong>{hub.name}</strong></span></div>
    <ArrowRight className="route-arrow" size={17} aria-hidden="true" />
    <div><MapPin size={17} aria-hidden="true" /><span><small>Drop-off</small><strong>{shelter.name}</strong></span></div>
  </div>
}

export const statusLabel: Record<RunStatus, string> = {
  OPEN: 'Open offer', CLAIMED: 'Claimed', IN_TRANSIT: 'In transit', CANCELLED: 'Cancelled', DELIVERED: 'Delivered',
}

const dayTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })

export function IntakeTime({ at }: { at: string }) {
  return <p>Intake cutoff <time dateTime={at}>{dayTime.format(new Date(at))}</time></p>
}

export function Timeline({ status }: { status: RunStatus }) {
  const milestones: RunStatus[] = status === 'CANCELLED'
    ? ['OPEN', 'CLAIMED', 'CANCELLED'] : ['OPEN', 'CLAIMED', 'IN_TRANSIT', 'DELIVERED']
  const current = milestones.indexOf(status)
  return <ol key={status} className="timeline" aria-label="Delivery progress">
    {milestones.map((step, index) => <li key={step}
      aria-current={index === current ? 'step' : undefined}
      className={index === current ? `current ${step === 'CANCELLED' ? 'cancelled' : ''}` : index < current ? 'complete' : ''}>
      <span className="timeline-dot" aria-hidden="true">{index < current || (index === current && step === 'DELIVERED') ? <Check size={12} strokeWidth={3}/> : index === current && step === 'CANCELLED' ? <X size={12}/> : null}</span>
      <span>{step === 'OPEN' ? 'Published' : statusLabel[step]}</span>
    </li>)}
  </ol>
}

interface RunCardProps {
  run: Run
  volunteerId?: string
  busy?: OperationKind
  disabled: boolean
  onAction?: (action: Action) => void
}

export function RunCard({ run, volunteerId, busy, disabled, onAction }: RunCardProps) {
  const [confirmCancelVersion, setConfirmCancelVersion] = useState<number | null>(null)
  const owner = volunteerId === run.assigneeUserId
  const action: Action | undefined = run.status === 'OPEN' ? 'CLAIM'
    : owner && run.status === 'CLAIMED' ? 'PICK_UP'
      : owner && run.status === 'IN_TRANSIT' ? 'DELIVER' : undefined
  const canCancel = Boolean(onAction && owner && run.status === 'CLAIMED')
  const confirmCancel = canCancel && confirmCancelVersion === run.version

  return <article className="surface run-card" data-status={run.status}>
    <div className="run-top">
      <span className={`status status-${run.status.toLowerCase()}`}>{statusLabel[run.status]}</span>
      <span className="run-version">Version {run.version}</span>
    </div>
    <Route hub={run.hub} shelter={run.shelter} />
    <div className="run-meta">
      <span><Package size={15} aria-hidden="true" />{run.quantity} blankets</span>
      <span><Clock3 size={15} aria-hidden="true" />{run.estimatedMinutes} min travel</span>
      {run.assigneeUserId && !volunteerId && <span>Volunteer {run.assigneeUserId}</span>}
    </div>
    <Timeline status={run.status} />
    {volunteerId && run.status === 'CANCELLED' && <p className="next-step">Reservation released. The coordinator can publish a replacement offer.</p>}
    {volunteerId && action && <p className="next-step">{action === 'CLAIM' ? 'Claim to reserve this load for pickup.' : action === 'PICK_UP' ? 'Confirm once you have the blankets. Pickup ends the cancellation window.' : 'Confirm after handing the blankets to shelter staff.'}</p>}
    {onAction && action && <div className="run-actions">
      <button type="button" className="button button-primary" disabled={disabled || confirmCancel} onClick={() => onAction(action)}>
        {busy === action ? <LoaderCircle className="spinner" size={17} aria-hidden="true" /> : action === 'CLAIM' ? <Hand size={18}/> : action === 'PICK_UP' ? <Truck size={18}/> : <Check size={18}/>}
        {busy === action ? `${operationLabels[action]}…` : operationLabels[action]}
      </button>
      {canCancel && !confirmCancel && <button type="button" className="button button-quiet" disabled={disabled} onClick={() => setConfirmCancelVersion(run.version)}>
        {busy === 'CANCEL' ? 'Cancelling…' : 'Cancel delivery'}
      </button>}
      {confirmCancel && <div className="confirmation">
        <p>Release the reserved blankets and return this demand to the coordinator?</p>
        <button type="button" className="button button-danger" disabled={disabled} onClick={() => { setConfirmCancelVersion(null); onAction('CANCEL') }}>Confirm cancellation</button>
        <button type="button" className="button button-quiet" onClick={() => setConfirmCancelVersion(null)}>Keep delivery</button>
      </div>}
    </div>}
  </article>
}
