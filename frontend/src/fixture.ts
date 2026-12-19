import { RelayError } from './relay'
import type { Action, Board, Comparison, Hub, Operation, Recommendation, Relay, Run, Shelter } from './relay'

export const fixtureAccounts = [
  { id: 'coord-01', label: 'Coordinator', detail: 'Publish offers and track inventory' },
  { id: 'vol-01', label: 'Volunteer 1', detail: 'Claim and deliver supplies' },
  { id: 'vol-02', label: 'Volunteer 2', detail: 'Practice a concurrent claim' },
] as const

export type FixtureAccount = typeof fixtureAccounts[number]['id']

const recommendation: Recommendation = {
  hubId: 'hub-01', shelterId: 'shelter-01', quantity: 10, estimatedMinutes: 18,
  reason: 'North Night Shelter has the highest urgency among feasible destinations.',
}

const comparison: Comparison = {
  priorityFirst: { urgentBlanketsAllocated: 10, totalBlanketsAllocated: 10, estimatedMinutes: 18 },
  firstComeFirstServed: { urgentBlanketsAllocated: 0, totalBlanketsAllocated: 10, estimatedMinutes: 7 },
}

interface Fixture {
  generation: string
  hubs: Hub[]
  shelters: Shelter[]
  runs: Run[]
  receipts: Record<string, Pick<Operation, 'path' | 'body'>>
}

function newFixture(): Fixture {
  return {
    generation: crypto.randomUUID(),
    hubs: [
      { id: 'hub-01', name: 'Campus Collection Point', available: 10, reserved: 0 },
      { id: 'hub-02', name: 'Community Collection Point', available: 6, reserved: 0 },
    ],
    shelters: [
      { id: 'shelter-01', name: 'North Night Shelter', priority: 'CRITICAL', unallocated: 10, incoming: 0, delivered: 0, intakeCutoffAt: '2026-12-19T14:30:00Z' },
      { id: 'shelter-02', name: 'Market Shelter', priority: 'STANDARD', unallocated: 10, incoming: 0, delivered: 0, intakeCutoffAt: '2026-12-19T15:30:00Z' },
      { id: 'shelter-03', name: 'East Community Shelter', priority: 'HIGH', unallocated: 10, incoming: 0, delivered: 0, intakeCutoffAt: '2026-12-19T15:00:00Z' },
    ],
    runs: [],
    receipts: {},
  }
}

let connection: Promise<IDBDatabase> | undefined

function openFixtureStore() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('warmrelay-local-fixture', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('scenario')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); connection = undefined }
      resolve(db)
    }
  }).catch((error: unknown) => {
    connection = undefined
    throw error
  })
  return connection
}

// A single read/write transaction serializes claims across tabs of the same browser profile.
async function transact<T>(fixtureKey: string, apply: (fixture: Fixture) => { result: T; update?: Fixture }): Promise<T> {
  try {
    const db = await openFixtureStore()
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('scenario', 'readwrite')
      const store = transaction.objectStore('scenario')
      const read = store.get(fixtureKey)
      let result: T
      let failure: unknown
      transaction.oncomplete = () => resolve(result)
      transaction.onabort = () => reject(failure ?? transaction.error)
      read.onsuccess = () => {
        try {
          const stored = read.result as Fixture | undefined
          const fixture = stored ?? newFixture()
          const applied = apply(fixture)
          result = applied.result
          if (!stored || applied.update) store.put(applied.update ?? fixture, fixtureKey)
        } catch (error) {
          failure = error
          transaction.abort()
        }
      }
    })
  } catch (error) {
    if (error instanceof RelayError) throw error
    throw new RelayError(0)
  }
}

function currentRecommendation(fixture: Fixture) {
  const campus = fixture.hubs[0]
  const north = fixture.shelters[0]
  return campus.available >= recommendation.quantity
      && north.unallocated >= recommendation.quantity
      && fixture.runs.every(run => run.status !== 'OPEN')
    ? recommendation : null
}

function boardFor(fixture: Fixture, id: FixtureAccount): Board {
  if (id === 'coord-01') {
    return {
      viewer: { userId: id, role: 'COORDINATOR' },
      hubs: fixture.hubs, shelters: fixture.shelters,
      recommendation: currentRecommendation(fixture), comparison, runs: fixture.runs,
    }
  }
  const canClaim = fixture.hubs[0].available >= recommendation.quantity
    && fixture.shelters[0].unallocated >= recommendation.quantity
  return {
    viewer: { userId: id, role: 'VOLUNTEER' },
    hubs: [], shelters: [], recommendation: null, comparison: null,
    runs: fixture.runs.filter(run => (run.status === 'OPEN' && canClaim) || run.assigneeUserId === id),
  }
}

function publish(fixture: Fixture, id: FixtureAccount, operation: Operation) {
  if (id !== 'coord-01') throw new RelayError(403, 'FORBIDDEN')
  const pair = JSON.parse(operation.body) as { hubId: string; shelterId: string }
  const next = currentRecommendation(fixture)
  if (!next || pair.hubId !== next.hubId || pair.shelterId !== next.shelterId) {
    throw new RelayError(409, 'RECOMMENDATION_STALE')
  }
  const { id: hubId, name: hubName } = fixture.hubs[0]
  const { id: shelterId, name: shelterName } = fixture.shelters[0]
  fixture.runs.push({
    id: crypto.randomUUID(), status: 'OPEN', version: 1, quantity: next.quantity,
    estimatedMinutes: next.estimatedMinutes, hub: { id: hubId, name: hubName },
    shelter: { id: shelterId, name: shelterName }, assigneeUserId: null,
  })
}

const requiredStatus = { CLAIM: 'OPEN', CANCEL: 'CLAIMED', PICK_UP: 'CLAIMED', DELIVER: 'IN_TRANSIT' } as const
const resultStatus = { CLAIM: 'CLAIMED', CANCEL: 'CANCELLED', PICK_UP: 'IN_TRANSIT', DELIVER: 'DELIVERED' } as const

function act(fixture: Fixture, id: FixtureAccount, operation: Operation) {
  if (id === 'coord-01') throw new RelayError(403, 'FORBIDDEN')
  const runId = decodeURIComponent(operation.path.split('/')[3] ?? '')
  const run = fixture.runs.find(item => item.id === runId)
  if (!run) throw new RelayError(404, 'RUN_NOT_FOUND')
  const { action, expectedVersion } = JSON.parse(operation.body) as { action: Action; expectedVersion: number }
  if (!Object.hasOwn(requiredStatus, action) || !Number.isInteger(expectedVersion)) throw new RelayError(400, 'INVALID_REQUEST')
  if (action === 'CLAIM' && run.assigneeUserId && run.assigneeUserId !== id) {
    throw new RelayError(409, 'ALREADY_CLAIMED')
  }
  if (action !== 'CLAIM' && run.assigneeUserId !== id) throw new RelayError(403, 'FORBIDDEN')
  if (run.version !== expectedVersion) throw new RelayError(409, 'STALE_VERSION')
  if (run.status !== requiredStatus[action]) throw new RelayError(409, 'INVALID_TRANSITION')
  const hub = fixture.hubs[0]
  const shelter = fixture.shelters[0]
  const amount = run.quantity
  switch (action) {
    case 'CLAIM':
      if (hub.available < amount || shelter.unallocated < amount) throw new RelayError(409, 'INSUFFICIENT_STOCK_OR_DEMAND')
      hub.available -= amount
      hub.reserved += amount
      shelter.unallocated -= amount
      shelter.incoming += amount
      run.assigneeUserId = id
      break
    case 'CANCEL':
      hub.available += amount
      hub.reserved -= amount
      shelter.unallocated += amount
      shelter.incoming -= amount
      break
    case 'PICK_UP':
      hub.reserved -= amount
      break
    case 'DELIVER':
      shelter.incoming -= amount
      shelter.delivered += amount
      break
  }
  run.status = resultStatus[action]
  run.version += 1
}

export function fixtureRelay(id: FixtureAccount, fixtureKey = 'current'): Relay {
  return {
    source: 'fixture',
    async getState(signal) {
      signal.throwIfAborted()
      return transact(fixtureKey, fixture => ({ result: { board: boardFor(fixture, id), scope: fixture.generation } }))
    },
    async send(operation, scope, signal) {
      signal.throwIfAborted()
      return transact(fixtureKey, fixture => {
        signal.throwIfAborted()
        if (fixture.generation !== scope) throw new RelayError(409, 'FIXTURE_RESET')
        const receiptKey = id + ':' + operation.key
        const receipt = fixture.receipts[receiptKey]
        if (receipt) {
          if (operation.path !== receipt.path || operation.body !== receipt.body) throw new RelayError(409, 'IDEMPOTENCY_KEY_REUSED')
          return { result: undefined }
        }
        if (operation.path === '/v1/runs') publish(fixture, id, operation)
        else act(fixture, id, operation)
        fixture.receipts[receiptKey] = { path: operation.path, body: operation.body }
        return { result: undefined, update: fixture }
      })
    },
    resetFixture: id === 'coord-01' ? scope => transact(fixtureKey, fixture => {
      if (scope !== fixture.generation) throw new RelayError(409, 'FIXTURE_RESET')
      return { result: undefined, update: newFixture() }
    }) : undefined,
  }
}
