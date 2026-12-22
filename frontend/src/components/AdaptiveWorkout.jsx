import { setLabel } from '../lib/history.ts'
import { speedUnitOf } from '../lib/speed.js'
import { useId, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { todayISO, uid } from '../lib/format.ts'
import { exerciseNameFor, t, tn } from '../lib/i18n.js'
import { exOr } from '../lib/exercises.ts'
import { isWarmupRow } from '../lib/workout-model.ts'
import { adaptationEquipment } from '../lib/fitness-coach/adapt.ts'
import { planFromProfile } from '../lib/fitness-coach/plan.js'
import { todaySnapshot } from '../lib/fitness-coach/today.js'
import { readCoachProfile, recordCoachEvent } from '../lib/fitness-coach/profile.js'
import { startCoachedSession } from '../sheets.jsx'
import { CoachRecoveryFields, swellingLabels } from './CoachRecoveryFields.jsx'
import { CalendarWorkStatus } from './CalendarWorkStatus.jsx'
import { PrescribedWorkStatus } from './PrescribedWorkStatus.jsx'
import { Thumb } from './Media.jsx'
import { Button, Segmented } from './ui.jsx'

const durationKey = 'gym_adaptive_minutes'
const presets = [15, 30, 45, 60]
const inputWidth = { width: '60%' }
const validMinutes = n => Number.isInteger(n) && n >= 1 && n <= 180
export function rememberedMinutes() {
  try {
    const n = Number(localStorage.getItem(durationKey))
    if (validMinutes(n)) return n
  } catch { /* storage may be unavailable */ }
  return 30
}

export function AdaptiveWorkoutDoor() {
  const configured = useStore(s => s.S.fitnessCoachEvents?.some(event => event.kind === 'goals' || event.kind === 'personalGoals' || event.kind === 'prescription'))
  if (!configured) return null
  return <Button size="sm" variant="ghost" icon="figureStrength"
    onClick={() => useUI.getState().openSheet(close => <AdaptiveWorkout close={close} />)}>
    Adaptive workout
  </Button>
}

export function DailyTrainer() {
  const state = useStore(s => s.S)
  const [blocked, setBlocked] = useState(null)
  if (!state.fitnessCoachEvents?.some(event => ['goals', 'personalGoals', 'prescription'].includes(event.kind))) return null
  const now = Date.now(), minutes = rememberedMinutes(), day = todayISO()
  const { workout: proposal, recovery, goals: dailyGoals } = todaySnapshot(state, { minutes, now, day })
  const goals = dailyGoals
    .filter(goal => !goal.invalid).sort((a, b) => b.priority - a.priority)
  const preview = { ...proposal, requestedMinutes: minutes, unavailable: [], day,
    recovery: readCoachProfile(state, now).recovery, unit: state.unit }
  return <section className="card" aria-label={t('Daily trainer')}>
    <h2>{t('Daily trainer')}</h2>
    <p className="small muted">{['fresh', 'unassessed'].includes(recovery.status) ? recoverySummary(recovery) + ' · ' + t(recovery.status === 'fresh' ? 'Recovery check-in current' : 'recovery needs review') : t('Recovery check-in needed') + ' · ' + t(recoveryLabels[recovery.status] || '')}</p>
    {!state.active && <>
      {proposal.entries.length > 0 && <p>{t('About {0} min, {1}.', Math.ceil(proposal.minutes), tn('{0} exercise', '{0} exercises', proposal.entries.length))}</p>}
      {(blocked || proposal.reason) && <p role="status">{t(blockedMessage(blocked || proposal.reason))}</p>}
      {proposal.reduced && <p>{t('Prescription reduced for this check-in.')}</p>}
      {proposal.entries.length > 0 && recovery.status === 'fresh' && <Button variant="primary" onClick={() => startCoachedSession({ minutes, preview }, { onBlocked: setBlocked })}>{t('Start recommended workout')}</Button>}
      <AdaptiveWorkoutDoor />
      <Button size="sm" variant="ghost" onClick={() => useUI.getState().openSheet(close => <AdaptiveWorkout close={close} editRecovery />)}>{t('Review recovery')}</Button>
    </>}
    {!state.active && <PrescribedWorkStatus slots={proposal.rehab} />}
    {goals.length > 0 && <ul className="small">{goals.map(goal => <li key={goal.index}>{goal.label || goal.name || goal.muscles?.join(', ') || t('Training goal')} · {goal.metric === 'qualitative' ? <>{t('{0} participation reports', goal.participation?.length || 0)}{goal.participation?.slice(0, 3).map(report => <div key={report.id}>{report.date || report.to || t('Unknown date')} {report.sport || ''} {report.observations?.map(o => o.text).join(' · ')}</div>)}</> : `${goal.coverage}/${goal.ideal}`}</li>)}</ul>}
  </section>
}

function blockedMessage(reason) {
  switch (reason) {
    case 'prescription-conflict': return 'Prescriptions disagree. Ask your clinician to review the competing revisions before starting a coached workout.'
    case 'goals-conflict': return 'Goal settings disagree. Review your goal revisions in your coaching setup.'
    case 'approval-unavailable': return 'No current prescription is available. Ask your clinician to review or renew it.'
    case 'goals-unavailable': return 'Set training goals in your coaching setup first.'
    case 'recovery-needed': return 'Recovery information is missing, uncertain, or out of date. Update your check-in to try again.'
    case 'symptoms-restricted': return 'Your check-in rules exclude the available exercises. Review the check-in or ask your clinician about alternatives.'
    case 'invalid-rehab-prescription': return 'Ask your clinician to review the rehabilitation timing or dependencies.'
    case 'preview-changed': return 'The prescription or workout inputs changed. Generate a new preview before starting.'
    case 'no-approved-deficit': return 'No approved exercise matches an outstanding goal.'
    case 'check-in-time': return 'A newer check-in is already recorded. Check the device time and reopen this sheet.'
    default: return 'No eligible workout fits right now. Check your recovery, equipment, or available time.'
  }
}

function recoverySummary(recovery) {
  return (recovery.observation.pain == null ? t('Some recovery information is unknown.') : t('Pain {0}/10', recovery.observation.pain)) + ' · ' + t('Swelling: {0}', t(swellingLabels[recovery.observation.swelling]))
}

const recoveryLabels = {
  unassessed: 'recovery needs review',
  missing: 'No recovery check-in yet.', unknown: 'Some recovery information is unknown.',
  stale: 'The previous check-in is out of date.', conflict: 'Check-ins disagree. Record a new observation.',
}

function AdaptiveWorkout({ close, editRecovery = false }) {
  const timeLabel = useId()
  const state = useStore(s => s.S)
  const { recovery, prescription, prescriptionRevisions, conflicts } = readCoachProfile(state, Date.now())
  const [draft, setDraft] = useState(() => ['fresh', 'unassessed'].includes(recovery.status) && !editRecovery ? null : { pain: '', swelling: 'unknown' })
  const [minutes, setMinutes] = useState(() => String(rememberedMinutes()))
  const [custom, setCustom] = useState(() => !presets.includes(rememberedMinutes()))
  const [unavailable, setUnavailable] = useState([])
  const [preview, setPreview] = useState(null)
  const [generationBlock, setGenerationBlock] = useState(null)
  const setBlocked = reason => setGenerationBlock(reason ? { reason, state: useStore.getState().S } : null)
  const clinicalBlock = conflicts.includes('prescription') ? 'prescription-conflict'
    : !prescription || Date.now() >= prescription.validUntil ? 'approval-unavailable' : null
  const blocked = (generationBlock?.state === state ? generationBlock.reason : null) || clinicalBlock
  const [rehab, setRehab] = useState(null)
  const [programme, setProgramme] = useState(null)
  const [activity, setActivity] = useState(null)
  const change = fn => { fn(); setPreview(null); setBlocked(null); setRehab(null); setProgramme(null); setActivity(null) }
  const edit = () => change(() => setDraft({ pain: '', swelling: 'unknown' }))

  const generate = () => {
    if (!validMinutes(Number(minutes))) return
    const store = useStore.getState()
    let now = Date.now()
    if (draft) {
      const at = now, id = uid()
      const value = { pain: draft.pain === '' ? null : Number(draft.pain), swelling: draft.swelling }
      try {
        store.update(s => recordCoachEvent(s, { kind: 'checkIn', id, at, value }))
        if (!useStore.getState().S.fitnessCoachEvents?.some(event => event.id === id)) throw new Error('Check-in was not saved')
      } catch {
        setPreview(null)
        setBlocked('check-in-time')
        setRehab(null)
        setActivity(null)
        return
      }
      setDraft(null)
      now = Date.now()
    }
    try { localStorage.setItem(durationKey, minutes) } catch { /* optional preference */ }
    const day = todayISO()
    const proposal = planFromProfile(useStore.getState().S, { minutes: Number(minutes), now, day, unavailable })
    setPreview(proposal.entries.length ? { ...proposal, requestedMinutes: Number(minutes), unavailable, day, recovery: readCoachProfile(useStore.getState().S, now).recovery, unit: useStore.getState().S.unit } : null)
    setBlocked(proposal.reason)
    setRehab(proposal.rehab)
    setProgramme(proposal.programme)
    setActivity({ held: proposal.recentActivity === 'hold-progression', credited: proposal.activityCredits?.some(Boolean) })
  }

  return <div className="sb" data-adaptive-workout>
    <h3>Adaptive workout</h3>
    {draft ? <CoachRecoveryFields value={draft} onChange={value => change(() => setDraft(value))}>
      {recovery.status !== 'fresh' && <p className="small muted" style={{ margin: 0 }}>{t(recoveryLabels[recovery.status])}</p>}
    </CoachRecoveryFields> : <div className="row between">
      <span className="small muted">{['fresh', 'unassessed'].includes(recovery.status)
        ? recoverySummary(recovery) + (recovery.status === 'unassessed' ? ' · ' + t(recoveryLabels.unassessed) : '')
        : t(recoveryLabels[recovery.status])}</span>
      <Button size="sm" variant="ghost" onClick={edit}>Update check-in</Button>
    </div>}
    <div style={{ marginTop: 12 }}>
      <div id={timeLabel} className="small muted" style={{ marginBottom: 4 }}>Available time</div>
      <Segmented ariaLabelledby={timeLabel} value={custom ? 'custom' : minutes} onChange={value => change(() => {
        setCustom(value === 'custom')
        if (value !== 'custom') setMinutes(value)
      })} options={[...presets.map(min => ({ value: String(min), label: t('{0} min', min) })),
        { value: 'custom', label: t('Custom') }]} />
      {custom && <label className="row between" style={{ marginTop: 8 }}>Available minutes
        <input className="field" style={inputWidth} type="number" inputMode="numeric" min="1" max="180" step="1"
          value={minutes} onChange={e => change(() => setMinutes(e.target.value))} />
      </label>}
    </div>
    {blocked && <div className="sb-note small" role="status">{blockedMessage(blocked)}</div>}
    {blocked === 'prescription-conflict' && <details className="small" style={{ marginTop: 8 }}>
      <summary>Review prescription revisions</summary>
      <p>Share these revision identifiers with your clinician. Coached workouts stay paused until the reviewed prescription is saved.</p>
      <ul>{[...new Set(prescriptionRevisions)].map(id => <li key={id}>{id}</li>)}</ul>
    </details>}
    <details className="small" style={{ marginTop: 8 }}>
      <summary>{t('Equipment')}{unavailable.length ? ` (${unavailable.length})` : ''}</summary>
      {adaptationEquipment(state, Date.now()).map(item => <label className="row" key={item}>
        <input type="checkbox" checked={!unavailable.includes(item)} aria-label={t(item)} onChange={e => change(() => {
          setUnavailable(e.target.checked ? unavailable.filter(x => x !== item) : [...unavailable, item])
        })} /> {t(item)}
      </label>)}
    </details>
    {activity?.held && <p className="small muted">{preview ? 'Progression paused after recent activity.'
      : 'Recent activity was considered for recovery.'}</p>}
    {activity?.credited && <p className="small muted">Logged activity counts toward your configured goals.</p>}
    <PrescribedWorkStatus slots={rehab} />
    <CalendarWorkStatus programme={programme} />
    {preview && <div data-adaptive-preview>
      <div className="small muted sb-total" role="status">{t('About {0} min, {1}.', Math.ceil(preview.minutes),
        tn('{0} exercise', '{0} exercises', preview.entries.length))}</div>
      <p className="small muted">{(preview.rehab?.some(slot => slot.planned) || preview.programme?.occurrences.some(slot => slot.planned)) ? 'Prioritises rehabilitation due in this window.'
        : preview.minimum ? 'Prioritises goals below their training minimum.'
        : 'Prioritises outstanding training goals.'}{preview.reduced && ' Prescription reduced for this check-in.'}</p>
      <div className="list sb-list">{preview.entries.map(entry => {
        const ex = exOr(entry.id)
        return <div className="item sb-item" key={entry.id} data-coach-exercise={entry.id}>
          <Thumb ex={ex} />
          <div className="grow">
            <div className="tt">{exerciseNameFor(ex)}</div>
            <div className="ss">{entry.sets.map(row => {
              const text = setLabel(entry.id, row, entry.target, speedUnitOf(useStore.getState().S), preview.unit)
              return isWarmupRow(row) ? 'Warmup: ' + text : text
            }).join(' · ')}</div>
          </div>
        </div>
      })}</div>
    </div>}
    <div className="sb-actions">
      {preview ? <Button variant="primary" icon="play" onClick={() => startCoachedSession({ minutes: Number(minutes), unavailable, preview }, {
        close, onBlocked: (reason, slots) => { setPreview(null); setBlocked(reason); setRehab(slots); setProgramme(null); setActivity(null) },
      })}>{t('Start workout')}</Button>
        : <Button variant="primary" disabled={!validMinutes(Number(minutes))} onClick={generate}>Generate workout</Button>}
    </div>
  </div>
}
