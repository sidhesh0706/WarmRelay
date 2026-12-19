import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fixtureRelay } from '../fixture'
import type { FixtureAccount } from '../fixture'
import { actionOperation, describeError, publishOperation, RelayError, sendWithRetry } from '../relay'
import type { Board, BoardSnapshot, Operation, Run } from '../relay'

export type Stage = 'shortage' | 'recommendation' | 'published' | 'race' | 'conflict' | 'restored' | 'replacement' | 'complete'
const volunteers = ['vol-01', 'vol-02'] as const
type Volunteer = typeof volunteers[number]
export type Snapshots = Record<FixtureAccount, BoardSnapshot>
export interface RaceResult {
  winner: Volunteer
  loser: Volunteer
  runId: string
  attemptedVersion: number
  status: number
  code: string
}

export function counts(board: Board) {
  const available = board.hubs.reduce((sum, hub) => sum + hub.available, 0)
  const reserved = board.hubs.reduce((sum, hub) => sum + hub.reserved, 0)
  const inTransit = board.runs.reduce((sum, run) => sum + (run.status === 'IN_TRANSIT' ? run.quantity : 0), 0)
  const delivered = board.shelters.reduce((sum, shelter) => sum + shelter.delivered, 0)
  const unallocated = board.shelters.reduce((sum, shelter) => sum + shelter.unallocated, 0)
  const incoming = board.shelters.reduce((sum, shelter) => sum + shelter.incoming, 0)
  const critical = board.shelters.filter(shelter => shelter.priority === 'CRITICAL')
  const criticalDemand = critical.reduce((sum, shelter) => sum + shelter.unallocated, 0)
  const criticalDelivered = critical.reduce((sum, shelter) => sum + shelter.delivered, 0)
  const urgentDemand = board.shelters.reduce((sum, shelter) => sum + (shelter.priority !== 'STANDARD' ? shelter.unallocated : 0), 0)
  return { available, reserved, inTransit, delivered, unallocated, incoming, urgentDemand, criticalDemand, criticalDelivered,
    inventory: available + reserved + inTransit + delivered, demand: unallocated + incoming + delivered }
}

interface GuideState {
  snapshots: Snapshots
  initial: ReturnType<typeof counts>
  stage: Stage
  race: RaceResult | null
}
interface Call {
  account: FixtureAccount
  operation: Operation
  scope: string
}
interface Batch {
  calls: Call[]
  next: Stage
  focus: FixtureAccount
  race?: { runId: string; version: number }
}

function request(snapshots: Snapshots, account: FixtureAccount, operation: Operation): Call {
  return { account, operation, scope: snapshots[account].scope }
}

function requireRun(snapshots: Snapshots, account: FixtureAccount, id: string): Run {
  const run = snapshots[account].board.runs.find(candidate => candidate.id === id)
  if (!run) throw new RelayError(404, 'RUN_NOT_FOUND')
  return run
}

function latestRun(snapshots: Snapshots) {
  const run = snapshots['coord-01'].board.runs.at(-1)
  if (!run) throw new RelayError(404, 'RUN_NOT_FOUND')
  return run
}

function publish(snapshots: Snapshots) {
  const recommendation = snapshots['coord-01'].board.recommendation
  if (!recommendation) throw new RelayError(409, 'RECOMMENDATION_STALE')
  return request(snapshots, 'coord-01', publishOperation(recommendation))
}

function batchFor(state: GuideState): Batch {
  const { snapshots, stage, race } = state
  if (stage === 'recommendation') {
    return { calls: [publish(snapshots)], next: 'published', focus: 'coord-01' }
  }
  if (stage === 'race') {
    const first = latestRun(snapshots)
    const runs = volunteers.map(account => requireRun(snapshots, account, first.id))
    if (runs.some(run => run.status !== 'OPEN' || run.version !== first.version)) {
      throw new RelayError(409, 'STALE_VERSION')
    }
    return { calls: volunteers.map((account, i) => request(snapshots, account, actionOperation(runs[i], 'CLAIM'))),
      race: { runId: first.id, version: first.version }, next: 'conflict', focus: 'coord-01' }
  }
  if (stage === 'conflict' && race) {
    const run = requireRun(snapshots, race.winner, race.runId)
    return { calls: [request(snapshots, race.winner, actionOperation(run, 'CANCEL'))], next: 'restored', focus: 'coord-01' }
  }
  if (stage === 'restored' && race) {
    return { calls: [publish(snapshots)], next: 'replacement', focus: race.loser }
  }
  if (stage === 'replacement' && race) {
    const current = latestRun(snapshots)
    const run = requireRun(snapshots, race.loser, current.id)
    const action = run.status === 'OPEN' ? 'CLAIM' : run.status === 'CLAIMED' ? 'PICK_UP' : run.status === 'IN_TRANSIT' ? 'DELIVER' : null
    if (!action) throw new RelayError(409, 'INVALID_TRANSITION')
    return { calls: [request(snapshots, race.loser, actionOperation(run, action))],
      next: action === 'DELIVER' ? 'complete' : 'replacement',
      focus: action === 'DELIVER' ? 'coord-01' : race.loser }
  }
  throw new RelayError(409, 'INVALID_TRANSITION')
}

function raceResult(batch: Batch, results: PromiseSettledResult<unknown>[], snapshots: Snapshots): RaceResult {
  const accepted = results.findIndex(result => result.status === 'fulfilled')
  const rejected = results.findIndex(result => result.status === 'rejected')
  const failure = results[rejected]
  if (accepted < 0 || !failure || failure.status !== 'rejected') throw new Error('Expected one accepted and one rejected claim')
  if (!(failure.reason instanceof RelayError) || failure.reason.status !== 409 || failure.reason.code !== 'ALREADY_CLAIMED') {
    throw failure.reason
  }
  const winner = batch.calls[accepted].account as Volunteer
  const loser = batch.calls[rejected].account as Volunteer
  const run = requireRun(snapshots, 'coord-01', batch.race!.runId)
  if (run.assigneeUserId !== winner || run.status !== 'CLAIMED' || run.version !== batch.race!.version + 1) {
    throw new RelayError(409, 'STALE_VERSION')
  }
  return { winner, loser, runId: run.id, attemptedVersion: batch.race!.version, status: failure.reason.status, code: failure.reason.code }
}

export function useGuidedDemo() {
  const [fixtureKey] = useState(() => 'walkthrough-' + crypto.randomUUID())
  const relays = useMemo(() => ({
    'coord-01': fixtureRelay('coord-01', fixtureKey),
    'vol-01': fixtureRelay('vol-01', fixtureKey),
    'vol-02': fixtureRelay('vol-02', fixtureKey),
  }), [fixtureKey])
  const [state, setState] = useState<GuideState | null>(null)
  const [role, setRole] = useState<FixtureAccount>('coord-01')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [pending, setPending] = useState<Batch | null>(null)
  const [resetPending, setResetPending] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const running = useRef(false)

  const read = useCallback(async (signal: AbortSignal): Promise<Snapshots> => {
    const [coord, one, two] = await Promise.all([
      relays['coord-01'].getState(signal), relays['vol-01'].getState(signal), relays['vol-02'].getState(signal),
    ])
    signal.throwIfAborted()
    if (coord.scope !== one.scope || coord.scope !== two.scope) throw new RelayError(409, 'FIXTURE_RESET')
    return { 'coord-01': coord, 'vol-01': one, 'vol-02': two }
  }, [relays])

  const load = useCallback(async (signal: AbortSignal, reset = false) => {
    setBusy(true)
    setError('')
    try {
      if (reset) {
        const current = await relays['coord-01'].getState(signal)
        await relays['coord-01'].resetFixture!(current.scope)
      }
      const snapshots = await read(signal)
      setState({ snapshots, initial: counts(snapshots['coord-01'].board), stage: 'shortage', race: null })
      setRole('coord-01')
      setPending(null)
      setResetPending(false)
    } catch (failure) {
      if (!signal.aborted) setError(describeError(failure))
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }, [read, relays])

  useEffect(() => {
    const abort = new AbortController()
    controller.current = abort
    void load(abort.signal)
    return () => abort.abort()
  }, [load])

  async function execute(batch: Batch) {
    if (!state || running.current) return
    const signal = controller.current!.signal
    running.current = true
    setBusy(true)
    setError('')
    setPending(batch)
    try {
      const outcomes = await Promise.allSettled(batch.calls.map(call =>
        sendWithRetry(relays[call.account], call.operation, call.scope, signal)))
      signal.throwIfAborted()
      // Retain the original operations (including UUID and version) until the
      // committed boards and both race responses have been verified.
      if (!batch.race) {
        const failed = outcomes.find(result => result.status === 'rejected')
        if (failed?.status === 'rejected') throw failed.reason
      }
      const snapshots = await read(signal)
      const race = batch.race ? raceResult(batch, outcomes, snapshots) : state.race
      setState({ ...state, snapshots, stage: batch.next, race })
      setRole(batch.race ? race!.winner : batch.focus)
      setPending(null)
    } catch (failure) {
      if (!signal.aborted) setError(describeError(failure))
    } finally {
      running.current = false
      if (!signal.aborted) setBusy(false)
    }
  }

  function restart() {
    if (busy || running.current) return
    setResetPending(true)
    reload(true)
  }

  function reload(reset: boolean) {
    running.current = true
    void load(controller.current!.signal, reset).finally(() => { running.current = false })
  }

  function advance() {
    if (busy || running.current) return
    if (resetPending || !state) {
      reload(resetPending)
      return
    }
    if (pending) {
      void execute(pending)
      return
    }
    if (state.stage === 'shortage' || state.stage === 'published') {
      const next = state.stage === 'shortage' ? 'recommendation' : 'race'
      setState({ ...state, stage: next })
      setRole(next === 'race' ? 'vol-01' : 'coord-01')
      return
    }
    if (state.stage === 'complete') {
      restart()
      return
    }
    try {
      void execute(batchFor(state))
    } catch (failure) {
      setError(describeError(failure))
    }
  }

  return { state, role, setRole, busy, pending, resetPending, error, advance, restart }
}
