import { setLabel } from '../lib/history.ts'
import { speedUnitOf } from '../lib/speed.js'
import { useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { fmtChatTimestamp, todayISO, uid } from '../lib/format.ts'
import { exerciseNameFor, t, tn } from '../lib/i18n.js'
import { exOr } from '../lib/exercises.ts'
import { requiredEquipment } from '../lib/equipment.js'
import { isWarmupRow } from '../lib/workout-model.ts'
import { adaptationEquipment } from '../lib/fitness-coach/adapt.ts'
import { currentLimits, planFromProfile } from '../lib/fitness-coach/plan.js'
import { todaySnapshot } from '../lib/fitness-coach/today.js'
import { validityEnd, readCoachProfile, recordCoachEvent } from '../lib/fitness-coach/profile.js'
import { startCoachedSession } from '../sheets.jsx'
import { CoachRecoveryFields, swellingLabels } from './CoachRecoveryFields.jsx'
import { CalendarWorkStatus } from './CalendarWorkStatus.jsx'
import { PrescribedWorkStatus } from './PrescribedWorkStatus.jsx'
import { Thumb } from './Media.jsx'
import { Button, Segmented } from './ui.jsx'
import { startPickerSheet } from './StartSheets.jsx'
import { openWorkoutAdaptation } from './AdaptRemainingWorkout.jsx'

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

function trainerAvailable(state, user) {
  return !!state.active || !!user || !!state.fitnessCoachEvents?.some(event => event.kind !== 'checkIn') || state.routines.some(r => /\blevel\s*[123]\b/i.test(r.name))
}

function needsProgrammeReview(state, programme, reason) {
  if (['prior-approval-expired', 'prior-approval-unknown'].includes(reason)) return true
  if (programme) return ['approval-unavailable', 'prescription-expired', 'programme-held', 'programme-review-required',
    'prescription-conflict', 'validity-unknown'].includes(reason)
    || programme.occurrences.some(item => item.reason === 'exercise-approval-unconfirmed')
  return reason === 'approval-unavailable' && state.routines.some(r => r.prog === 'off' && /\blevel\s*[123]\b/i.test(r.name))
}

function prescriptionBlock({ conflicts, prescription, sourcePrescription = prescription, programme }, now) {
  if (conflicts.includes('prescription')) return 'prescription-conflict'
  if (!prescription) return 'approval-unavailable'
  const expiry = validityEnd(prescription.validUntil, prescription.openEnded)
  if (programme?.reason === 'transition-evidence-review') return programme.reason
  if (programme?.status === 'held' && (sourcePrescription?.programme?.hold || prescription.programme?.hold)) return 'programme-held'
  const sourceExpiry = validityEnd(sourcePrescription?.validUntil, sourcePrescription?.openEnded)
  if (sourceExpiry !== null && sourceExpiry !== Infinity && now >= sourceExpiry) return 'prescription-expired'
  if (sourcePrescription?.programme && sourcePrescription.openEnded === true) {
    if (expiry === null) return 'prior-approval-unknown'
    if (expiry !== Infinity && now >= expiry) return 'prior-approval-expired'
  }
  if (expiry === null) return 'validity-unknown'
  if (now >= expiry) return 'prescription-expired'
  if (programme?.status === 'held') {
    if (programme.reason === 'transition-evidence-review') return programme.reason
    return prescription.programme?.hold ? 'programme-held' : 'programme-review-required'
  }
  return programme?.status === 'invalid' ? 'programme-review-required' : null
}

export function AdaptiveWorkoutDoor() {
  const configured = useStore(s => trainerAvailable(s.S, s.user))
  if (!configured) return null
  return <Button size="sm" variant="ghost" icon="figureStrength"
    onClick={() => useUI.getState().openSheet(close => <AdaptiveWorkout close={close} />)}>
    Adaptive workout
  </Button>
}

export function DailyTrainer() {
  const navigate = useNavigate()
  const state = useStore(s => s.S)
  const user = useStore(s => s.user)
  const [blocked, setBlocked] = useState(null)
  const openRecovery = () => useUI.getState().openSheet(close => <AdaptiveWorkout close={close} editRecovery />)
  if (!trainerAvailable(state, user)) {
    const { recovery } = readCoachProfile(state, Date.now())
    return <section className="card" aria-label={t('Recovery')}>
      {recovery.observation && <p className="small muted">{recoverySummary(recovery)}</p>}
      <Button size="sm" variant="ghost" onClick={openRecovery}>{t('Update recovery')}</Button>
    </section>
  }
  const now = Date.now(), minutes = rememberedMinutes(), day = todayISO()
  const { workout: proposal, recovery, goals: dailyGoals, programme, prescription: effectivePrescription } =
    todaySnapshot(state, { minutes, now, day })
  const profile = readCoachProfile(state, now)
  const reason = prescriptionBlock({ ...profile, prescription: effectivePrescription,
    sourcePrescription: profile.prescription, programme }, now) || blocked || proposal.reason
  const goals = dailyGoals
    .filter(goal => !goal.invalid).sort((a, b) => b.priority - a.priority)
  const preview = { ...proposal, requestedMinutes: minutes, unavailable: [], day,
    recovery: profile.recovery, unit: state.unit }
  return <section className="card" aria-label={t('Daily trainer')}>
    <h2>{t('Daily trainer')}</h2>
    <p className="small muted">{recoverySummary(recovery)}</p>
    {state.active ? <>
      <Button variant="primary" icon={state.active.editingWorkoutId ? 'pencil' : 'play'}
        onClick={() => navigate('/workout')}>
        {state.active.editingWorkoutId ? t('Edit') : t('Resume workout')}
      </Button>
      {!state.active.editingWorkoutId && state.active.coach && <Button size="sm" variant="ghost" icon="swap"
        onClick={() => openWorkoutAdaptation(state.active.id)}>
        {t('Adapt remaining workout')}
      </Button>}
    </> : <>
      {proposal.entries.length > 0 && <p>{t('About {0} min, {1}.', Math.ceil(proposal.minutes), tn('{0} exercise', '{0} exercises', proposal.entries.length))}</p>}
      {reason && <p role="status">{t(blockedMessage(reason))}</p>}
      {user && needsProgrammeReview(state, programme, reason) &&
        <Button size="sm" variant="ghost" icon="calendar" onClick={() => navigate('/settings')}>
          {t('Review rehabilitation programme')}
        </Button>}
      {proposal.reduced && <p>{t('Prescription reduced for this check-in.')}</p>}
      <Button variant="primary" icon="figureStrength"
        onClick={() => useUI.getState().openSheet(close => <AdaptiveWorkout close={close} />)}>
        {t('Start adaptive workout')}
      </Button>
      {(reason || !proposal.entries.length) && <Button size="sm" variant="ghost" icon="swap" onClick={startPickerSheet}>
        {t('Choose a different workout')}
      </Button>}
    </>}
    <Button size="sm" variant="ghost" onClick={openRecovery}>{t('Update recovery')}</Button>
    {goals.length > 0 && <p className="small muted">{t('Current focus')}: {goals[0].label || goals[0].name || goals[0].muscles?.join(', ') || t('Training goal')}</p>}
  </section>
}

function blockedMessage(reason) {
  switch (reason) {
    case 'prior-approval-expired': return t('Prior exercise approval') + ': ' + t('Prescription expired. Ask your clinician to review or renew it.')
    case 'prior-approval-unknown': return t('Prior exercise approval') + ': ' + t('Prescription validity is unknown.')
    case 'prescription-conflict': return 'Prescriptions disagree. Ask your clinician to review the competing revisions before starting a coached workout.'
    case 'goals-conflict': return 'Goal settings disagree. Review your goal revisions in your coaching setup.'
    case 'prescription-expired': return 'Prescription expired. Ask your clinician to review or renew it.'
    case 'programme-held': return 'Rehabilitation programme held. Recovery can still be recorded.'
    case 'transition-evidence-review': return 'Stage transition evidence needs review.'
    case 'validity-unknown': return 'Prescription validity is unknown.'
    case 'programme-review-required': return 'Clinical programme needs review.'
    case 'approval-unavailable': return 'No current prescription is available. Ask your clinician to review or renew it.'
    case 'goals-unavailable': return 'Set training goals in your coaching setup first.'
    case 'recovery-needed': return 'Recovery information is missing, uncertain, or out of date. Update your check-in to try again.'
    case 'symptoms-restricted': return 'Your check-in rules exclude the available exercises. Review the check-in or ask your clinician about alternatives.'
    case 'invalid-rehab-prescription': return 'Ask your clinician to review the rehabilitation timing or dependencies.'
    case 'preview-changed': return 'The prescription or workout inputs changed. Generate a new preview before starting.'
    case 'no-approved-deficit': return 'No approved exercise matches an outstanding goal.'
    case 'check-in-save': return 'Could not save'
    case 'check-in-time': return 'A newer check-in is already recorded. Check the device time and reopen this sheet.'
    default: return 'No eligible workout fits right now. Check your recovery, equipment, or available time.'
  }
}

const recoveryLabels = {
  fresh: 'Recovery check-in current',
  missing: 'No recovery check-in yet.', unknown: 'Some recovery information is unknown.',
  stale: 'The previous check-in is out of date.', conflict: 'Check-ins disagree. Record a new observation.',
}

function recoverySummary(recovery) {
  const status = t(recoveryLabels[recovery.status] || '')
  if (!recovery.observation) return t('Recovery check-in needed') + ' · ' + status
  const { pain, swelling } = recovery.observation
  const symptoms = pain == null ? t('Some recovery information is unknown.') : t('Pain {0}/10', pain)
  return [t('Saved'), Number.isFinite(recovery.at) ? fmtChatTimestamp(recovery.at) : null,
    symptoms, t('Swelling: {0}', t(swellingLabels[swelling] || 'Unknown')),
    ['stale', 'unknown'].includes(recovery.status) ? t('Recovery check-in needed') : null,
    recovery.status === 'unassessed' ? null : status].filter(Boolean).join(' · ')
}

function recoveryDraft(recovery, prefill = false) {
  const observation = prefill && ['fresh', 'unassessed'].includes(recovery.status) ? recovery.observation : null
  return { pain: observation?.pain == null ? '' : String(observation.pain), swelling: observation?.swelling || 'unknown' }
}

function AdaptiveWorkout({ close, editRecovery = false }) {
  const navigate = useNavigate()
  const timeLabel = useId()
  const state = useStore(s => s.S)
  const user = useStore(s => s.user)
  const now = Date.now()
  const profile = readCoachProfile(state, now)
  const { prescription, recovery, programme: currentProgramme } = currentLimits(state, now)
  const { prescriptionRevisions, conflicts } = profile
  const [draft, setDraft] = useState(() => ['fresh', 'unassessed'].includes(recovery.status) && !editRecovery ? null : recoveryDraft(recovery, editRecovery))
  const [minutes, setMinutes] = useState(() => String(rememberedMinutes()))
  const [custom, setCustom] = useState(() => !presets.includes(rememberedMinutes()))
  const [unavailable, setUnavailable] = useState([])
  const equipment = [...new Set([...adaptationEquipment(state, Date.now()), ...state.routines.flatMap(r => r.ex.map(ex => exOr(ex.id)).flatMap(requiredEquipment))])].sort()
  const [preview, setPreview] = useState(null)
  const [generationBlock, setGenerationBlock] = useState(null)
  const [saveError, setSaveError] = useState(null)
  const setBlocked = reason => setGenerationBlock(reason ? { reason, state: useStore.getState().S } : null)
  const clinicalBlock = prescriptionBlock({ conflicts, prescription, sourcePrescription: profile.prescription,
    programme: currentProgramme }, now)
  const blocked = clinicalBlock || (generationBlock?.state === state ? generationBlock.reason : null)
  const [rehab, setRehab] = useState(null)
  const [programme, setProgramme] = useState(null)
  const [activity, setActivity] = useState(null)
  const change = fn => { fn(); setPreview(null); setBlocked(null); setRehab(null); setProgramme(null); setActivity(null) }
  const edit = () => change(() => setDraft(recoveryDraft(recovery, true)))

  const saveRecovery = () => {
    setSaveError(null)
    if (!draft) return true
    const at = Date.now(), id = uid()
    const value = { pain: draft.pain === '' ? null : Number(draft.pain), swelling: draft.swelling }
    try {
      useStore.getState().update(s => recordCoachEvent(s, { kind: 'checkIn', id, at, value }))
      if (!useStore.getState().S.fitnessCoachEvents?.some(event => event.id === id)) throw new Error('Check-in was not saved')
    } catch (error) {
      setPreview(null)
      setSaveError(error.message === 'Check-in must be newer than the latest observation' ? 'check-in-time' : 'check-in-save')
      setRehab(null)
      setActivity(null)
      return false
    }
    change(() => setDraft(null))
    return true
  }

  const generate = () => {
    if (!validMinutes(Number(minutes)) || !saveRecovery()) return
    const now = Date.now()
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
    <h3>{t(editRecovery ? 'Update recovery' : 'Adaptive workout')}</h3>
    <p className="small muted" role="status">{recoverySummary(recovery)}</p>
    {draft ? <>
      <CoachRecoveryFields value={draft} onChange={value => change(() => setDraft(value))} />
      <Button variant="primary" onClick={saveRecovery}>{t('Save')}</Button>
    </> : <Button size="sm" variant="ghost" onClick={edit}>{t('Update check-in')}</Button>}
    {saveError && <p role="alert">{t(blockedMessage(saveError))}</p>}
    {editRecovery && blocked && <div className="sb-note small" role="status">{t(blockedMessage(blocked))}</div>}
    {!editRecovery && <>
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
    {blocked && <div className="sb-note small" role="status">{t(blockedMessage(blocked))}</div>}
    {user && needsProgrammeReview(state, currentProgramme, blocked) &&
      <Button size="sm" variant="ghost" icon="calendar" onClick={() => navigate('/settings')}>
        {t('Review rehabilitation programme')}
      </Button>}
    {blocked === 'prescription-conflict' && <details className="small" style={{ marginTop: 8 }}>
      <summary>Review prescription revisions</summary>
      <p>Share these revision identifiers with your clinician. Coached workouts stay paused until the reviewed prescription is saved.</p>
      <ul>{[...new Set(prescriptionRevisions)].map(id => <li key={id}>{id}</li>)}</ul>
    </details>}
    {blocked && !preview && <Button size="sm" variant="ghost" icon="swap" onClick={startPickerSheet}>
      {t('Choose a different workout')}
    </Button>}
    <details className="small adaptive-equipment" style={{ marginTop: 8 }}>
      <summary>{t('Equipment')}{unavailable.length ? ` (${unavailable.length})` : ''}</summary>
      {equipment.map(item => <label className="row" key={item}>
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
    </>}
  </div>
}
