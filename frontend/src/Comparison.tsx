import { BarChart3 } from 'lucide-react'
import { useState } from 'react'
import type { Comparison as ComparisonData, Metrics } from './relay'
import { SectionTitle } from './ui'

const benchmark: ComparisonData = {
  priorityFirst: { urgentBlanketsAllocated: 130, totalBlanketsAllocated: 170, estimatedMinutes: 220 },
  firstComeFirstServed: { urgentBlanketsAllocated: 70, totalBlanketsAllocated: 170, estimatedMinutes: 144 },
}

const metrics: { key: keyof Metrics; label: string; unit: string }[] = [
  { key: 'urgentBlanketsAllocated', label: 'Urgent blankets', unit: 'blankets' },
  { key: 'totalBlanketsAllocated', label: 'All blankets', unit: 'blankets' },
  { key: 'estimatedMinutes', label: 'Total travel', unit: 'min' },
]

export function AllocationEvidence({ comparison, fixture }: { comparison: ComparisonData; fixture: boolean }) {
  const [offline, setOffline] = useState(false)
  const data = offline ? benchmark : comparison

  return <section id="evidence" aria-labelledby="evidence-title" className="dashboard-section">
    <SectionTitle id="evidence-title" title="Allocation evidence">Compare priority-based dispatch with first-come, first-served.</SectionTitle>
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
        <div><strong>{offline ? '+85.7%' : '+' + (data.priorityFirst.urgentBlanketsAllocated - data.firstComeFirstServed.urgentBlanketsAllocated)}</strong>{offline ? 'urgent allocation' : 'urgent blankets'}</div>
        <div><strong>+{data.priorityFirst.estimatedMinutes - data.firstComeFirstServed.estimatedMinutes} min</strong>additional travel</div>
      </div>
      <div className="legend" aria-label="Chart legend"><span><i className="priority-fill" /> Priority first</span><span><i className="fcfs-fill" /> First come, first served</span></div>
      <div className="chart" key={String(offline)}>
        {metrics.map(({ key, label, unit }) => {
          const priority = data.priorityFirst[key]
          const fcfs = data.firstComeFirstServed[key]
          const scale = Math.max(priority, fcfs, 1) * 1.08
          return <div className="metric" key={key}>
            <h4>{label}</h4>
            <div className="bar-row"><span className="bar-track" aria-hidden="true"><span className="priority-fill" style={{ width: (priority / scale * 100) + '%' }} /></span><strong><span className="sr-only">Priority first </span>{priority} <small>{unit}</small></strong></div>
            <div className="bar-row"><span className="bar-track" aria-hidden="true"><span className="fcfs-fill" style={{ width: (fcfs / scale * 100) + '%' }} /></span><strong><span className="sr-only">First come, first served </span>{fcfs} <small>{unit}</small></strong></div>
          </div>
        })}
      </div>
      <p className="chart-note">{offline
        ? 'Priority first allocated 60 more urgent blankets and added 76 minutes of estimated travel across the benchmark.'
        : 'Urgent means critical or high priority. Travel is estimated across proposed trips.'}</p>
    </div>
  </section>
}
