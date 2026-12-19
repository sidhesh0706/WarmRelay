import { BarChart3, CircleAlert, History, LayoutDashboard, LoaderCircle, LogOut, PackageOpen, RefreshCw, RotateCcw, Truck, Warehouse } from 'lucide-react'
import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { DispatchActivity } from './DispatchActivity'
import { Coordinator, Volunteer } from './Dashboards'
import { fixtureAccounts, fixtureRelay } from './fixture'
import type { FixtureAccount } from './fixture'
import { liveConfigured, liveRelay, logoutLive } from './live'
import { operationLabels } from './relay'
import type { Relay } from './relay'
import { SignIn } from './SignIn'
import { readStored, writeStored } from './storage'
import { Brand, Feedback, SourceBadge } from './ui'
import { useBoard } from './useBoard'

type Session = 'live' | FixtureAccount
const sessionKey = 'warmrelay-session'
const updatedTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })

function restoreSession(): Session | null {
  const stored = readStored<Session>(sessionKey)
  if (stored === 'live') return liveConfigured ? stored : null
  return fixtureAccounts.some(account => account.id === stored) ? stored : null
}

const GuidedDemo = lazy(() => import('./guide/GuidedDemo').then(module => ({ default: module.GuidedDemo })))

export function App() {
  if (new URLSearchParams(location.search).has('guide')) {
    return <Suspense fallback={<main className="signout-progress"><h1 role="status">Opening the guided demo…</h1></main>}><GuidedDemo /></Suspense>
  }
  return <SessionApp />
}

function SessionApp() {
  const [session, setSession] = useState<Session | null>(restoreSession)
  const [signInMessage, setSignInMessage] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const relay = useMemo(() => session === 'live' ? liveRelay : session ? fixtureRelay(session) : null, [session])

  function start(next: Session) {
    setSignInMessage('')
    writeStored(sessionKey, next)
    setSession(next)
  }

  const stop = useCallback(async (expired = false) => {
    setSigningOut(true)
    setSession(null)
    writeStored(sessionKey, null)
    try {
      if (session === 'live') await logoutLive()
      setSignInMessage(expired ? 'Your AWS session ended. Sign in again to continue.' : '')
    } catch {
      setSignInMessage('The session was closed on this screen. Close this tab to clear its local session storage.')
    } finally {
      setSigningOut(false)
    }
  }, [session])

  const expire = useCallback(() => { void stop(true) }, [stop])

  if (signingOut) return <main className="signout-progress"><p role="status" className="loading"><LoaderCircle size={21} className="spinner" aria-hidden="true" /> Signing out…</p></main>

  return relay
    ? <Workspace onSwitch={start} key={session} relay={relay} onLogout={() => void stop()} onExpired={expire} />
    : <SignIn message={signInMessage} onLive={() => start('live')} onFixture={start} />
}

const coordinatorNav = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'inventory', label: 'Inventory', icon: Warehouse },
  { id: 'runs', label: 'Runs', icon: Truck },
  { id: 'evidence', label: 'Intelligence', icon: BarChart3 },
]

const volunteerNav = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'active', label: 'Active', icon: Truck },
  { id: 'offers', label: 'Offers', icon: PackageOpen },
  { id: 'history', label: 'History', icon: History },
]

function Workspace({ relay, onLogout, onExpired, onSwitch }: {
  onSwitch: (account: FixtureAccount) => void
  relay: Relay; onLogout: () => void; onExpired: () => void
}) {
  const controller = useBoard(relay, onExpired)
  const { board, busy, pending, readError, notice, refreshing } = controller
  const [confirmReset, setConfirmReset] = useState(false)
  const fixture = relay.source === 'fixture'
  const coordinator = board?.viewer.role === 'COORDINATOR'
  const disabled = Boolean(busy || pending || readError)

  return <div className="app-shell">
    <a href="#overview" className="skip-link">Skip to dashboard</a>
    <header className="topbar">
      <Brand />
      {board && <nav aria-label="Dashboard sections">{(coordinator ? coordinatorNav : volunteerNav).filter(item => item.id !== 'evidence' || board.comparison).map(({ id, label, icon: Icon }) =>
        <a key={id} href={`#${id}`}><Icon size={16} aria-hidden="true" />{label}</a>,
      )}<a href="?lab=1" target="_blank" rel="noopener noreferrer">Scenario Lab<span className="sr-only"> (opens in a new tab)</span></a></nav>}
      <div className="topbar-actions">
        <SourceBadge fixture={fixture} />
        {board && <span className="account-tag"><span className="account-avatar" aria-hidden="true">{coordinator ? 'C' : 'V'}</span><span>{board.viewer.userId}<small>{coordinator ? 'Coordinator' : 'Volunteer'}</small></span></span>}
        <button type="button" className="button button-quiet signout" onClick={onLogout} disabled={Boolean(busy)} aria-label="Sign out">
          <LogOut size={17} aria-hidden="true" /><span>Sign out</span>
        </button>
      </div>
    </header>
    <div className="workspace">
      <main className={board ? 'dashboard' : 'dashboard dashboard-loading'} id="overview" tabIndex={-1}>
        <div className="dashboard-header">
          <div><h1>{board ? coordinator ? 'Coordinator dashboard' : 'Volunteer dashboard' : readError ? 'Connection interrupted' : 'Connecting to WarmRelay'}</h1>
            {board && <p className="mobile-account">Signed in as {board.viewer.userId}</p>}
            <p className="intro">{board ? coordinator ? 'Winter relief · Blanket distribution' : 'Claim, collect and deliver blankets.' : readError ? 'Check your connection and try again.' : 'Retrieving your dispatch board.'}</p>
          </div>
          {board && <div className="refresh-tools">
            {fixture && <select className="role-switch" aria-label="Switch sandbox role" value={board.viewer.userId} disabled={Boolean(busy || pending)}
              onChange={event => {
                const next = fixtureAccounts.find(account => account.id === event.target.value)
                if (next) onSwitch(next.id)
              }}>
              {fixtureAccounts.map(account => <option key={account.id} value={account.id}>{account.label}</option>)}
            </select>}
            {controller.updatedAt && <time className="last-refresh" dateTime={controller.updatedAt.toISOString()}>Updated {updatedTime.format(controller.updatedAt)}</time>}
            <button type="button" className="button button-secondary" onClick={() => void controller.refresh()} disabled={refreshing || Boolean(busy)}>
              <RefreshCw size={16} className={refreshing ? 'spinner' : undefined} aria-hidden="true" /> Refresh
            </button>
            <label className="auto-refresh"><input type="checkbox" checked={controller.autoRefresh} onChange={event => controller.setAutoRefresh(event.target.checked)} /> Auto refresh</label>
          </div>}
        </div>
        {notice && <Feedback notice={notice} dismiss={controller.dismissNotice} />}
        {pending && !busy && <div className="feedback warning" role="status">
          <CircleAlert size={19} aria-hidden="true" />
          <div><strong>Pending action · {operationLabels[pending.kind]}</strong><p>Retry to check the outcome using the original request.</p></div>
          <button type="button" className="button button-secondary" onClick={() => void controller.submit(pending)}>Retry action</button>
        </div>}
        {readError && <div className="feedback error" role="alert">
          <CircleAlert size={19} aria-hidden="true" /><div><strong>Could not refresh the board</strong><p>{readError}</p></div>
          {!board && <button type="button" className="button button-secondary" disabled={refreshing} onClick={() => void controller.refresh()}>Try again</button>}
        </div>}
        {!board && refreshing && <p role="status" className="loading"><LoaderCircle size={21} className="spinner" aria-hidden="true" /> Loading board…</p>}
        {board && !fixture && <DispatchActivity items={controller.activity}/>}
        {board && (coordinator
          ? <Coordinator fixture={fixture} board={board} busy={busy} pending={pending} disabled={disabled} submit={operation => void controller.submit(operation)} />
          : <Volunteer board={board} busy={busy} pending={pending} disabled={disabled} submit={operation => void controller.submit(operation)} />)}
        {fixture && <div className="fixture-banner">
          <span>Local fixture · shared across tabs</span>
          <a className="button button-quiet guide-fixture-link" href="?guide=1" target="_blank" rel="noopener noreferrer">Guided demo <span className="sr-only">(opens in a new tab)</span></a>
          {relay.resetFixture && board && <button type="button" className="button button-quiet" disabled={disabled} onClick={() => setConfirmReset(value => !value)}>
            <RotateCcw size={15} aria-hidden="true" /> Reset fixture
          </button>}
          {confirmReset && <div className="confirmation">
            <p>Restore the initial local inventory and clear fixture run history for all tabs in this browser profile?</p>
            <button type="button" className="button button-danger" disabled={disabled} onClick={() => { setConfirmReset(false); void controller.resetFixture() }}>Confirm fixture reset</button>
            <button type="button" className="button button-quiet" onClick={() => setConfirmReset(false)}>Keep fixture</button>
          </div>}
        </div>}
      </main>
    </div>
  </div>
}
