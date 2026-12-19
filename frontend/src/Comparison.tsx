import { BarChart3 } from 'lucide-react'
import { useState } from 'react'
import type { Comparison as ComparisonData, Metrics } from './relay'
import { SectionTitle } from './ui'

const benchmark: ComparisonData = {
  priorityFirst: { urgentBlanketsAllocated: 130, totalBlanketsAllocated: 170, estimatedMinutes: 220 },
  firstComeFirstServed: { urgentBlanketsAllocated: 70, totalBlanketsAllocated: 170, estimatedMinutes: 144 },
}

function AllocationRow({ name, values, scale }: { name: string; values: Metrics; scale: number }) {
  const { urgentBlanketsAllocated: urgent, totalBlanketsAllocated: total, estimatedMinutes } = values
  const share = total ? Math.round(urgent / total * 1000) / 10 : null
  return <div className="strategy">
    <h4>{name}</h4>
    <div>
      <div className="measure"><span><b>{urgent}</b> urgent of {total} blankets</span><strong>{share === null ? '—' : share + '%'}</strong></div>
      <span className="bar-track" aria-hidden="true"><span className="priority-fill" style={{width: Math.min(100, share ?? 0) + '%'}} /></span>
    </div>
    <div>
      <div className="measure"><span>Est. travel</span><strong>{estimatedMinutes} min</strong></div>
      <span className="bar-track" aria-hidden="true"><span className="travel-fill" style={{width: estimatedMinutes / scale * 100 + '%'}} /></span>
    </div>
  </div>
}

const signed = (n: number) => n > 0 ? '+' + n : String(n)

export function AllocationEvidence({ comparison, fixture }: { comparison: ComparisonData; fixture: boolean }) {
  const [offline, setOffline] = useState(false)
  const data = offline ? benchmark : comparison

  const { priorityFirst: priority, firstComeFirstServed: fcfs } = data
  const minutes = priority.estimatedMinutes - fcfs.estimatedMinutes
  const urgent = priority.urgentBlanketsAllocated - fcfs.urgentBlanketsAllocated
  const scale = Math.max(priority.estimatedMinutes, fcfs.estimatedMinutes, 1)
  return <section id="evidence" aria-labelledby="evidence-title" className="dashboard-section">
    <SectionTitle id="evidence-title" title="Allocation evidence">Compare proposed allocations before delivery. Urgent shelters have critical or high priority.</SectionTitle>
    <div className="surface evidence">
      <div className="evidence-header">
        <div className="evidence-name"><span className="resource-icon"><BarChart3 size={21} aria-hidden="true" /></span><h3>{offline ? 'Offline synthetic benchmark' : 'Fixed scenario baseline'}</h3></div>
        <div className="segmented chart-toggle" role="group" aria-label="Comparison dataset">
          <button type="button" aria-pressed={!offline} onClick={() => setOffline(false)}>Scenario baseline</button>
          <button type="button" aria-pressed={offline} onClick={() => setOffline(true)}>12-fixture benchmark</button>
        </div>
      </div>
      <p className="chart-caption">{offline
        ? '12 synthetic scenarios · proposed allocations and summed travel time.'
        : (fixture ? 'Local fixture' : 'AWS API') + ' · fixed comparison of initial proposed trips.'}</p>
      <div className="impact" aria-live="polite">
        <div><strong>{offline ? '+85.7%' : signed(urgent)}</strong>{offline ? 'urgent allocation' : 'urgent blankets'}</div>
        <div><strong>{signed(minutes)} min</strong>travel difference</div>
      </div>
      <div className="strategies" key={String(offline)}>
        <AllocationRow name="Priority first" values={priority} scale={scale}/>
        <AllocationRow name="First come, first served" values={fcfs} scale={scale}/>
      </div>
      <p className="chart-note">{offline
        ? 'Priority first allocated 60 more urgent blankets and added 76 minutes of estimated travel across the benchmark.'
        : 'Percentages show the urgent share of proposed blankets.'}</p>
    </div>
  </section>
}
