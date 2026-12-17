import { exOr } from '../lib/exercises.ts'
import { exerciseNameFor } from '../lib/i18n.js'

function description(slot) {
  if (slot.status === 'completed') return 'Prescribed dose completed'
  if (slot.reportedStatus === 'complete') return 'Completion reported (set measurements unavailable)'
  if (slot.reportedStatus === 'partial') return 'Partial completion reported (set measurements unavailable)'
  if (slot.reportedStatus === 'conflict') return 'Competing completion reports need review'
  if (slot.status === 'partial') {
    const progress = 'Partially completed (' + slot.completedRows + '/' + slot.minimum + ' work sets)'
    return slot.planned ? progress + ' · Remaining dose planned' : progress
  }
  if (slot.status === 'missed') return 'Prescribed window missed'
  return slot.planned ? 'Due dose planned' : 'Due dose deferred'
}

export function PrescribedWorkStatus({ slots }) {
  if (!slots?.length) return null
  const needsReview = slots.some(slot => slot.status !== 'completed' && slot.reportedStatus !== 'complete' && !slot.planned)
  return <div className="sb-note small" role="status">
    <ul>{slots.map(slot => <li key={slot.id + ':' + slot.opensAt}>
      {exerciseNameFor(exOr(slot.id))} · {description(slot)}
    </li>)}</ul>
    {needsReview && <p>Review missed, deferred or unfinished rehabilitation with your clinician before rescheduling.</p>}
  </div>
}
