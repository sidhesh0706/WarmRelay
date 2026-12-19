import { ArrowRight, Check, Cloud, FlaskConical, Route, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { fixtureAccounts } from './fixture'
import type { FixtureAccount } from './fixture'
import { describeSignInError, liveConfigured, loginLive } from './live'
import { Winter } from './Winter'
import { RaceEvidence } from './DispatchActivity'
import { Brand } from './ui'

interface SignInProps {
  message: string
  onLive: () => void
  onFixture: (id: FixtureAccount) => void
}

export function SignIn({ message, onLive, onFixture }: SignInProps) {
  const [fixture, setFixture] = useState(!liveConfigured)
  const [account, setAccount] = useState<FixtureAccount>('coord-01')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const passwordInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (error && !busy && !fixture) passwordInput.current?.focus()
  }, [busy, error, fixture])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !liveConfigured) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const username = String(fields.get('username') ?? '').trim()
    const password = String(fields.get('password') ?? '')
    if (!username || !password) {
      setError('Enter your username and password.')
      return
    }
    setError('')
    setBusy(true)
    try {
      await loginLive(username, password)
      onLive()
    } catch (failure) {
      setError(describeSignInError(failure))
      if (passwordInput.current) passwordInput.current.value = ''
    } finally {
      setBusy(false)
    }
  }

  return <main className="sign-in">
    <section className="sign-in-story" aria-labelledby="story-title">
      <Winter cover />
      <Brand />
      <div className="story-content">
        <p className="story-event">AWS × WeMakeDevs · Winter Hacks 2026</p>
        <h1 id="story-title">Warmth where<br />it’s <em>needed most.</em></h1>
        <p className="story-description">Match donated blankets with urgent shelter requests and follow each delivery from pickup to handoff.</p>
      </div>
    </section>

    <section className="sign-in-panel" aria-labelledby="sign-in-title">
      <div className="sign-in-content">
        <a className="guide-entry" href="?guide=1">
          <Route size={24} aria-hidden="true"/>
          <span><strong>Try the guided demo</strong><small>Follow one delivery from shortage to recovery · no account needed</small></span>
          <ArrowRight size={19} aria-hidden="true"/>
        </a>
        <a className="lab-entry" href="?lab=1">
          <FlaskConical size={22} aria-hidden="true"/>
          <span><strong>Explore Scenario Lab</strong><small>500 seeded scenarios · compare allocation policies offline</small></span>
          <ArrowRight size={18} aria-hidden="true"/>
        </a>
        <RaceEvidence/>
        <div className="entry-divider"><span>Open a workspace</span></div>
        <h2 id="sign-in-title">{fixture ? 'Explore the sandbox' : 'Sign in to WarmRelay'}</h2>
        <p className="intro">{fixture ? 'Choose any role and explore freely. Changes stay in this browser.' : 'AWS-connected workspace · team accounts only. Actions update the shared demo inventory.'}</p>
        <button type="button" className="mode-link" disabled={busy} onClick={() => { setFixture(!fixture); setError('') }}>
          {fixture ? <><Cloud size={21} /><span><strong>Return to AWS sign-in</strong><small>Genuine AWS-connected workspace</small></span></> :
            <><FlaskConical size={21} /><span><strong>Try the demo without signing in</strong><small>Regular sandbox · free exploration in this browser</small></span></>}
          <ArrowRight size={18} />
        </button>
        {message && !fixture && <p className="form-message" role="status">{message}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {fixture ? <form className="sign-in-form" onSubmit={event => { event.preventDefault(); onFixture(account) }}>
          <fieldset className="account-options">
            <legend>Choose your demo role</legend>
            {fixtureAccounts.map(option => <label key={option.id} className={account === option.id ? 'account-option selected' : 'account-option'}>
              <input type="radio" name="fixture-account" value={option.id} checked={account === option.id} onChange={() => setAccount(option.id)} />
              <span><strong>{option.label}</strong><small>{option.detail}</small></span>
              {account === option.id && <Check size={18} aria-hidden="true" />}
            </label>)}
          </fieldset>
          <button type="submit" className="button button-primary sign-in-submit">Open fixture <ArrowRight size={18} aria-hidden="true" /></button>
          <p className="signin-footnote"><FlaskConical size={16} aria-hidden="true" /> Sandbox changes stay in this browser and are shared across tabs.</p>
        </form> : <form className="sign-in-form" onSubmit={submit}>
          {!liveConfigured && <p className="form-message">Add the public AWS configuration from <code>.env.example</code> to <code>.env.local</code> and restart Vite.</p>}
          <label className="input-label">Username<input autoComplete="username" name="username" required spellCheck={false} autoCapitalize="none" disabled={busy || !liveConfigured} /></label>
          <label className="input-label">Password<input ref={passwordInput} autoComplete="current-password" name="password" type="password" required disabled={busy || !liveConfigured} /></label>
          <button type="submit" className="button button-primary sign-in-submit" disabled={busy || !liveConfigured}>
            {busy ? 'Signing in…' : 'Sign in'} {busy ? <LoaderCircle className="spinner" size={18} aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
          </button>
        </form>}
      </div>
    </section>
  </main>
}
