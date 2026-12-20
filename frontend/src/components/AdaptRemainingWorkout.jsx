import { setLabel } from '../lib/history.ts'
import { speedUnitOf } from '../lib/speed.js'
import { useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exOr } from '../lib/exercises.ts'
import { exerciseNameFor, t } from '../lib/i18n.js'
import { uid } from '../lib/format.ts'
import { isWarmupRow } from '../lib/workout-model.ts'
import { adaptationEquipment, previewWorkoutAdaptation } from '../lib/fitness-coach/adapt.ts'
import { CoachRecoveryFields } from './CoachRecoveryFields.jsx'
import { CalendarWorkStatus } from './CalendarWorkStatus.jsx'
import { PrescribedWorkStatus } from './PrescribedWorkStatus.jsx'
import { Button } from './ui.jsx'

const exerciseName = id => exerciseNameFor(exOr(id))
const unfinished = entry => entry.sets.filter(row => row.done !== true)

export function openWorkoutAdaptation(activeId, onApplied) {
  useUI.getState().openSheet(close => <AdaptRemainingWorkout activeId={activeId} close={close} onApplied={onApplied} />)
}

function AdaptRemainingWorkout({ activeId, close, onApplied }) {
  const state = useStore(s => s.S)
  const active = state.active
  const [minutes, setMinutes] = useState(() => String(Math.max(0, (active?.coach?.minutes ?? 0)
    - Math.floor(Math.max(0, Date.now() - (active?.coach?.at ?? active?.start)) / 60000))))
  const [skip, setSkip] = useState('')
  const [unavailable, setUnavailable] = useState(() => active?.coach?.unavailable || [])
  const [checkIn, setCheckIn] = useState(null)
  const [review, setReview] = useState(null)
  const [message, setMessage] = useState('')
  const change = fn => { fn(); setReview(null); setMessage('') }
  if (active?.id !== activeId || !active.coach) return <p role="status">This workout has ended.</p>
  const validTime = minutes !== '' && Number.isInteger(Number(minutes)) && Number(minutes) >= 0 && Number(minutes) <= 180
  const equipment = adaptationEquipment(state, Date.now())
  const restSeconds = () => {
    const timer = useUI.getState().timer
    return timer && !timer.ready ? Math.max(0, timer.left) : 0
  }
  const reviewChanges = () => {
    if (!validTime) return
    const now = Date.now()
    const request = { minutes: Number(minutes), skip, unavailable, leadingRestSec: restSeconds(),
      checkIn: checkIn && { id: uid(), at: now,
        value: { pain: checkIn.pain === '' ? null : Number(checkIn.pain), swelling: checkIn.swelling } } }
    const live = useStore.getState().S
    const proposal = live.active?.id === activeId && previewWorkoutAdaptation(live, { ...request, now })
    setReview(proposal ? { request, proposal } : null)
    setMessage(proposal ? '' : 'The workout or check-in changed. Reopen this sheet to review it.')
  }
  const apply = () => {
    if (!review) return
    const store = useStore.getState()
    if (useUI.getState().work || restSeconds() > (review.request.leadingRestSec ?? 0) || !store.adaptCoachedWorkout(review.request, review.proposal)) {
      setReview(null)
      setMessage('The workout or coaching inputs changed. Review the changes again.')
      return
    }
    onApplied?.(store.S.active, useStore.getState().S.active)
    close()
  }
  const proposed = review?.proposal
  const remaining = proposed?.active.entries.filter(entry => !proposed.active.coach.pausedPartialIds.includes(entry.id) && unfinished(entry).length) ?? []
  const omitted = active.entries.filter(entry => unfinished(entry).length
    && !remaining.some(next => next.id === entry.id)).map(entry => exerciseName(entry.id))

  return <div className="sb" data-workout-adaptation style={{ display: 'grid', gap: 8 }}>
    <h3>Adapt remaining workout</h3>
    <label className="row between">Minutes remaining
      <input className="field" type="number" min="0" max="180" step="1" inputMode="numeric"
        value={minutes} onChange={e => change(() => setMinutes(e.target.value))} style={{ width: '50%' }} />
    </label>
    <label className="row between">Skip exercise
      <select className="field" style={{ width: '60%' }} value={skip}
        onChange={e => change(() => setSkip(e.target.value))}>
        <option value="">None</option>
        {active.entries.filter(entry => unfinished(entry).length)
          .map(entry => <option key={entry.id} value={entry.id}>{exerciseName(entry.id)}</option>)}
      </select>
    </label>
    {equipment.length > 0 && <details>
      <summary>Unavailable equipment{unavailable.length > 0 ? ' (' + unavailable.length + ')' : ''}</summary>
      {equipment.map(item => <label className="row" style={{ minHeight: 44 }} key={item}>
        <input type="checkbox" checked={unavailable.includes(item)} onChange={e => change(() => {
          setUnavailable(e.target.checked ? [...unavailable, item] : unavailable.filter(x => x !== item))
        })} />{t(item)}
      </label>)}
    </details>}
    {checkIn ? <CoachRecoveryFields value={checkIn} onChange={value => change(() => setCheckIn(value))} />
      : <Button size="sm" variant="ghost" onClick={() => change(() => setCheckIn({ pain: '', swelling: 'unknown' }))}>Update check-in</Button>}
    {message && <p role="status">{message}</p>}
    <PrescribedWorkStatus slots={proposed?.rehab} />
    <CalendarWorkStatus programme={proposed?.programme} />
    {proposed && <div className="sb-note small" role="status"><div>
      {remaining.length > 0
        ? <p>Estimated {Math.ceil(proposed.minutes)} min with rest and setup. {Math.max(0, Number(minutes) - Math.ceil(proposed.minutes))} min unallocated.</p>
        : <p>No further sets planned. You can finish and save completed work.</p>}
      {omitted.length > 0 && <p>Exercises left out include {omitted.join(', ')}.</p>}
      {proposed.missedDoses.length > 0 && <p>Prescribed sets still due for {proposed.missedDoses.map(exerciseName).join(', ')}. Review the shortfall with your clinician.</p>}
      {(proposed.minimumShortfalls ?? 0) > 0 && <p>Some training minimums cannot be covered in this session.</p>}
      {proposed.recentActivity && <p>Recent activity was considered for recovery.</p>}
      {proposed.reason === 'prescription-conflict' && <p>Prescriptions disagree. Ask your clinician to review them.</p>}
      {proposed.reason === 'invalid-rehab-prescription' && <p>Ask your clinician to review the rehabilitation timing or dependencies.</p>}
      {proposed.reason === 'approval-unavailable' && <p>A current prescription is required for further coached work.</p>}
      {proposed.reason === 'recovery-needed' && <p>Update your recovery check-in to review eligible exercises.</p>}
      {proposed.reason === 'symptoms-restricted' && <p>Your check-in rules exclude the available exercises.</p>}
      {proposed.reduced && <p>Prescription reduced for this check-in.</p>}
      {remaining.length > 0 && <ul>{remaining.map(entry => <li key={entry.id}>{exerciseName(entry.id)}
        <div>{unfinished(entry).map(row => {
          const label = setLabel(entry.id, row, entry.target, speedUnitOf(state), proposed.unit)
          return isWarmupRow(row) ? 'Warmup · ' + label : label
        }).join(' · ')}</div>
      </li>)}</ul>}
    </div></div>}
    <div className="sb-actions">
      {review ? <Button variant="primary" onClick={apply}>Apply changes</Button>
        : <Button variant="primary" disabled={!validTime} onClick={reviewChanges}>Review changes</Button>}
    </div>
  </div>
}
