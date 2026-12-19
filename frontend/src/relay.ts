export type Role = 'COORDINATOR' | 'VOLUNTEER'
export type Priority = 'CRITICAL' | 'HIGH' | 'STANDARD'
export type RunStatus = 'OPEN' | 'CLAIMED' | 'IN_TRANSIT' | 'CANCELLED' | 'DELIVERED'
export type Action = 'CLAIM' | 'CANCEL' | 'PICK_UP' | 'DELIVER'
export type OperationKind = 'PUBLISH' | 'DEMAND' | Action

export interface Viewer {
  userId: string
  role: Role
}

export interface Place {
  id: string
  name: string
}

export interface Hub extends Place {
  available: number
  reserved: number
}

export interface Shelter extends Place {
  demandVersion?: number
  priority: Priority
  unallocated: number
  incoming: number
  delivered: number
  intakeCutoffAt: string
}

export interface Recommendation {
  hubId: string
  shelterId: string
  quantity: number
  estimatedMinutes: number
  reason: string
}

export interface Metrics {
  urgentBlanketsAllocated: number
  totalBlanketsAllocated: number
  estimatedMinutes: number
}

export interface Comparison {
  priorityFirst: Metrics
  firstComeFirstServed: Metrics
}

export interface Run {
  id: string
  status: RunStatus
  version: number
  quantity: number
  estimatedMinutes: number
  hub: Place
  shelter: Place
  assigneeUserId: string | null
}

export interface DemandResult {
  shelter: Shelter
  withdrawnOfferIds: string[]
  recommendation: Recommendation | null
}

export interface Board {
  viewer: Viewer
  hubs: Hub[]
  shelters: Shelter[]
  recommendation: Recommendation | null
  comparison: Comparison | null
  runs: Run[]
}

export interface BoardSnapshot {
  board: Board
  scope: string
}

type RunPath = `/v1/shelters/${string}/demand` | '/v1/runs' | `/v1/runs/${string}/actions`

export interface Operation {
  readonly key: string
  readonly path: RunPath
  readonly body: string
  readonly kind: OperationKind
}

export interface Relay {
  source: 'live' | 'fixture'
  getState(signal: AbortSignal): Promise<BoardSnapshot>
  send(operation: Operation, scope: string, signal: AbortSignal): Promise<void | DemandResult>
  resetFixture?(scope: string): Promise<void>
}

export function publishOperation({ hubId, shelterId }: Recommendation): Operation {
  return { key: crypto.randomUUID(), path: '/v1/runs', body: JSON.stringify({ hubId, shelterId }), kind: 'PUBLISH' }
}

export function demandOperation(shelter: Shelter, outstanding: number, priority: Priority): Operation {
  return {
    kind: 'DEMAND',
    key: crypto.randomUUID(),
    path: `/v1/shelters/${encodeURIComponent(shelter.id)}/demand`,
    body: JSON.stringify({ outstanding, priority, expectedVersion: shelter.demandVersion ?? 0 }),
  }
}

export function actionOperation(run: Run, action: Action): Operation {
  return {
    key: crypto.randomUUID(),
    path: `/v1/runs/${encodeURIComponent(run.id)}/actions`,
    body: JSON.stringify({ action, expectedVersion: run.version }),
    kind: action,
  }
}

export class RelayError extends Error {
  constructor(readonly status: number, readonly code = '') {
    super(code || `Request failed (${status})`)
  }
}

export const operationLabels: Record<OperationKind, string> = {
  DEMAND: 'Update demand',
  PUBLISH: 'Publish offer',
  CLAIM: 'Claim delivery',
  CANCEL: 'Cancel delivery',
  PICK_UP: 'Confirm pickup',
  DELIVER: 'Confirm delivery',
}

const errorMessages: Record<string, string> = {
  DEMAND_COMMITTED: 'Include all incoming blankets in outstanding demand. Review the refreshed board.',
  DEMAND_STALE: 'Another edit or delivery changed demand. Reopen the editor to review the current figures.',
  SHELTER_NOT_FOUND: 'Shelter unavailable. Refresh and choose another shelter.',
  INVALID_RESPONSE: 'WarmRelay returned unexpected data. Try refreshing the board.',
  INVALID_REQUEST: 'This request could not be accepted. Refresh the board before trying again.',
  ALREADY_CLAIMED: 'Another volunteer claimed this delivery first.',
  STALE_VERSION: 'This delivery changed while you were viewing it.',
  INVALID_TRANSITION: 'This action is no longer available for the delivery.',
  INSUFFICIENT_STOCK_OR_DEMAND: 'Available stock or shelter demand has changed.',
  RECOMMENDATION_STALE: 'The available allocation has changed.',
  IDEMPOTENCY_KEY_REUSED: 'The request key was already used for a different action. Review the refreshed board before submitting again.',
  RUN_NOT_FOUND: 'This delivery is no longer available.',
  FORBIDDEN: 'Your account cannot perform this action.',
  UNAUTHENTICATED: 'Your session ended. Sign in again.',
  FIXTURE_RESET: 'The local fixture was reset in another tab.',
}

export function describeError(error: unknown) {
  if (!(error instanceof RelayError)) return 'Something went wrong. Try refreshing the board.'
  if (Object.hasOwn(errorMessages, error.code)) return errorMessages[error.code]
  if (error.status === 401) return errorMessages.UNAUTHENTICATED
  if (error.status === 403) return errorMessages.FORBIDDEN
  if (error.status === 404) return errorMessages.RUN_NOT_FOUND
  if (error.status === 409) return 'The board changed before this action could be completed.'
  if (error.status === 429) return 'WarmRelay is receiving too many requests. Try again shortly.'
  if (error.status >= 500) return 'The service is temporarily unavailable. Try again shortly.'
  if (error.status === 0) return 'Could not confirm the response. Check your connection and try again.'
  return 'The service could not complete the request.'
}

export function retryable(error: unknown) {
  return error instanceof RelayError && (error.status === 0 || error.status === 429 || error.status >= 500)
}

function wait(delay: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, delay)
    function abort() {
      window.clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

export async function sendWithRetry(relay: Relay, operation: Operation, scope: string, signal: AbortSignal) {
  for (let attempt = 0; ; attempt += 1) {
    signal.throwIfAborted()
    try {
      return await relay.send(operation, scope, signal)
    } catch (error) {
      if (!retryable(error) || attempt === 2) throw error
      await wait(500 * 2 ** attempt + Math.random() * 300, signal)
    }
  }
}
