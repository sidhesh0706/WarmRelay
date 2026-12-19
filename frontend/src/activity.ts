import type { Board, DemandResult, Recommendation, Run, Shelter } from './relay'

export interface Dispatch {
  label: string
  destination: string
  detail: string
}

export interface Entry {
  title: string
  detail: string
  announced?: boolean
  comparison?: [Dispatch, Dispatch]
}

function proposal(board: Board, route: Recommendation | null, label: string): Dispatch {
  if (!route) return { label, destination: 'No new recommendation', detail: 'Check existing trips and available stock.' }
  return {
    label,
    destination: board.shelters.find(s => s.id === route.shelterId)?.name ?? 'Recommended shelter',
    detail: [board.hubs.find(h => h.id === route.hubId)?.name, route.quantity + ' blankets', route.estimatedMinutes + ' min'].filter(Boolean).join(' · '),
  }
}

function terms(s: Shelter) {
  return (s.unallocated + s.incoming) + ' outstanding · ' + s.priority.toLowerCase()
}

function explainOffers(result: DemandResult, removed: Run[], first?: Run) {
  const { shelter, withdrawnOfferIds } = result
  const count = withdrawnOfferIds.length
  if (!count) return first
    ? 'No offers withdrawn. Check the refreshed offer version before claiming.'
    : 'No offers withdrawn.'

  const names = removed.map(run => run.shelter.name).join(', ')
  const summary = count + (count === 1 ? ' open offer withdrawn' : ' open offers withdrawn') +
    (names ? ' (' + names + '). ' : '. ')
  if (count === 1 && first?.shelter.id === shelter.id && shelter.unallocated < first.quantity) {
    return summary + (shelter.unallocated === 0
      ? 'All demand here is covered or cleared.'
      : 'Only ' + shelter.unallocated + ' still needed, below the ' + first.quantity + '-blanket load.')
  }
  return summary + 'The revised priority plan excluded ' + (count === 1 ? 'this route.' : 'these routes.')
}

export function demandEntry(board: Board, result: DemandResult, retry: boolean): Entry {
  const { shelter, withdrawnOfferIds: ids, recommendation } = result
  const prior = board.shelters.find(s => s.id === shelter.id)
  const removed = board.runs.filter(r => ids.includes(r.id))
  const first = ids.length ? removed[0] : board.runs.find(r => r.status === 'OPEN' && r.shelter.id === shelter.id)
  const before = first ? {
    label: 'Before · open offer',
    destination: first.shelter.name,
    detail: first.hub.name + ' · ' + first.quantity + ' blankets · ' + first.estimatedMinutes + ' min',
  } : proposal(board, board.recommendation, 'Before · proposed')
  const reason = explainOffers(result, removed, first)
  const protectedLoad = shelter.incoming ? shelter.incoming + ' incoming protected. ' + shelter.unallocated + ' still unallocated.' : ''
  return {
    title: shelter.name + ' · ' + (!retry && prior ? terms(prior) + ' → ' : '') + terms(shelter),
    detail: [reason, protectedLoad, recommendation?.reason].filter(Boolean).join(' '),
    comparison: [
      retry ? { label: 'Before', destination: 'Original view unavailable', detail: 'Retried request' } : before,
      proposal(board, recommendation, recommendation ? 'After edit · proposed' : 'After edit'),
    ],
  }
}

const labels: Record<Run['status'], string> = {
  OPEN: 'Offer open', CLAIMED: 'Claimed', IN_TRANSIT: 'In transit', DELIVERED: 'Delivered', CANCELLED: 'Cancelled',
}

// Snapshot differences are observations. They cannot establish the cause of a missing run.
export function observations(old: Board, next: Board, edit?: DemandResult): Entry[] {
  const entries: Entry[] = []
  for (const shelter of next.shelters) {
    const prior = edit?.shelter.id === shelter.id ? edit.shelter : old.shelters.find(s => s.id === shelter.id)
    if (prior && terms(prior) !== terms(shelter)) {
      entries.push({ title: shelter.name, detail: terms(prior) + ' → ' + terms(shelter) })
    }
  }
  for (const run of next.runs) {
    const prior = old.runs.find(r => r.id === run.id)
    if (prior?.version === run.version && prior.status === run.status) continue
    const renewed = prior?.status === 'OPEN' && run.status === 'OPEN'
    entries.push({
      title: run.shelter.name + ' · ' + (renewed ? 'Offer revised' : labels[run.status]),
      detail: run.quantity + ' blankets from ' + run.hub.name + ' · version ' + run.version +
        (renewed ? '. Review the new version before claiming.' : ''),
    })
  }
  for (const run of old.runs) {
    if (run.status === 'OPEN' && !next.runs.some(r => r.id === run.id) && !edit?.withdrawnOfferIds.includes(run.id)) {
      entries.push({ title: run.shelter.name + ' · Offer no longer listed', detail: run.quantity + ' blankets from ' + run.hub.name })
    }
  }
  return entries
}
