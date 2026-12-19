export type Priority = 'CRITICAL' | 'HIGH' | 'STANDARD'
export type Policy = 'priorityFirst' | 'firstComeFirstServed'
export type Disruption = { type: 'none' | 'delay' | 'closure' | 'shortage' | 'cancellation'; hub: number; shelter: number; value: number }
export interface Scenario {
  name: string
  hubs: { stock: number }[]
  shelters: { demand: number; priority: Priority; deadline: number }[]
  routes: (number | null)[][]
  volunteers: { available: boolean; capacity: number }[]
  disruption: Disruption
}
export interface Metrics {
  urgentBlanketsAllocated: number
  totalBlanketsAllocated: number
  estimatedMinutes: number
}
export interface Plan extends Metrics {
  uncappedTrips: number
  offers: { hub: number; shelter: number; minutes: number }[]
}
export interface Variant {
  event: Disruption
  policies: Record<Policy, Plan>
}
export interface Case {
  id: string
  scenario: Scenario
  variants: Record<string, Variant>
}
export interface Dataset {
  schemaVersion: number
  provenance: { provider: string; name: string; datasetId?: string; requestedRows: number; estimatedCredits: number }
  validation: { received: number; accepted: number; rejected: { row: number; reason: string }[]; sourceSha256: string; disruptionCounts: Record<string, number>; coverage: { prioritySortedRequestCases: number } }
  totals: Record<'baseline' | 'scripted', Record<Policy, Metrics>>
  outcomes: Record<'baseline' | 'scripted', { priorityHigher: number; equal: number; fcfsHigher: number }>
  requestOrderSensitivity: { trials: number; totals: Record<Policy, Metrics>; outcomes: { priorityHigher: number; equal: number; fcfsHigher: number } }
  cases: Case[]
}
export const policyLabels: Record<Policy, string> = { priorityFirst: 'Priority first', firstComeFirstServed: 'First come, first served' }
export const hubName = (i: number) => `Collection centre ${i + 1}`
export const shelterName = (i: number) => `Shelter ${i + 1}`
export const eligible = (s: Scenario) => s.volunteers.filter(v => v.available && v.capacity >= 10).length

export function describeEvent(event: Disruption) {
  const route = `Centre ${event.hub + 1} → shelter ${event.shelter + 1}`
  switch (event.type) {
    case 'closure': return `${route} · road closed`
    case 'delay': return `${route} · +${event.value} min`
    case 'shortage': return `Centre ${event.hub + 1} · ${event.value} fewer blankets`
    case 'cancellation': return `Volunteer ${event.hub + 1} withdraws before dispatch`
    default: return 'Original conditions'
  }
}

export function applyEvent(scenario: Scenario, event: Disruption): Scenario {
  const snapshot = structuredClone(scenario)
  const { hub, shelter, value, type } = event
  if (type === 'closure') snapshot.routes[hub][shelter] = null
  if (type === 'delay') snapshot.routes[hub][shelter] = snapshot.routes[hub][shelter]! + value
  if (type === 'shortage') snapshot.hubs[hub].stock -= value
  if (type === 'cancellation') snapshot.volunteers[hub].available = false
  return snapshot
}
