import type { Board, DemandResult, Run } from './relay'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasText(value: unknown) {
  return typeof value === 'string' && value.length > 0
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isPositiveCount(value: unknown) {
  return isCount(value) && value > 0
}

function isPlace(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && hasText(value.id) && hasText(value.name)
}

function isHub(value: unknown) {
  return isPlace(value) && isCount(value.available) && isCount(value.reserved)
}

function isShelter(value: unknown) {
  return isPlace(value)
    && (value.priority === 'STANDARD' || value.priority === 'HIGH' || value.priority === 'CRITICAL')
    && (value.demandVersion === undefined || isCount(value.demandVersion))
    && isCount(value.unallocated) && isCount(value.incoming) && isCount(value.delivered)
    && typeof value.intakeCutoffAt === 'string' && Number.isFinite(Date.parse(value.intakeCutoffAt))
}

function isRecommendation(value: unknown) {
  return isRecord(value) && hasText(value.hubId) && hasText(value.shelterId) && typeof value.reason === 'string'
    && isPositiveCount(value.quantity) && isCount(value.estimatedMinutes)
}

function isMetrics(value: unknown) {
  return isRecord(value) && isCount(value.urgentBlanketsAllocated) && isCount(value.totalBlanketsAllocated)
    && isCount(value.estimatedMinutes)
}

function isComparison(value: unknown) {
  return isRecord(value) && isMetrics(value.priorityFirst) && isMetrics(value.firstComeFirstServed)
}

export function isRun(value: unknown): value is Run {
  return isRecord(value) && hasText(value.id) && isPositiveCount(value.version)
    && isPositiveCount(value.quantity) && isCount(value.estimatedMinutes)
    && isPlace(value.hub) && isPlace(value.shelter)
    && (value.status === 'OPEN' ? value.assigneeUserId === null
      : (value.status === 'CLAIMED' || value.status === 'IN_TRANSIT' || value.status === 'CANCELLED' || value.status === 'DELIVERED')
        && hasText(value.assigneeUserId))
}

export function isDemandResult(value: unknown): value is DemandResult {
  return isRecord(value) && isShelter(value.shelter)
    && Array.isArray(value.withdrawnOfferIds) && value.withdrawnOfferIds.every(hasText)
    && (value.recommendation === null || isRecommendation(value.recommendation))
}

export function isBoard(value: unknown): value is Board {
  if (!isRecord(value) || !isRecord(value.viewer) || !hasText(value.viewer.userId)
    || (value.viewer.role !== 'COORDINATOR' && value.viewer.role !== 'VOLUNTEER')
    || !Array.isArray(value.hubs) || !value.hubs.every(isHub)
    || !Array.isArray(value.shelters) || !value.shelters.every(isShelter)
    || !Array.isArray(value.runs) || !value.runs.every(isRun)) return false
  const { role, userId } = value.viewer
  if (role === 'VOLUNTEER') {
    return value.hubs.length === 0 && value.shelters.length === 0
      && value.recommendation === null && value.comparison === null
      && value.runs.every(run => run.status === 'OPEN' || run.assigneeUserId === userId)
  }
  return (value.recommendation === null || isRecommendation(value.recommendation))
    && (value.comparison === null || isComparison(value.comparison))
}
