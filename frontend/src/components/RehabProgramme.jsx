import { controlProgramme } from '../lib/fitness-coach/programme-transition.js'
import { reviewProgramme, recordTolerance } from '../lib/fitness-coach/programme-review.js'
import { useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exerciseNameFor, t, tn } from '../lib/i18n.js'
import { exOr, isAssisted, isOneLimb } from '../lib/exercises.ts'
import { exLine, modeOf } from '../lib/history.ts'
import { exUnitOf, viewTarget } from '../lib/ex-unit.js'
import { speedUnitOf } from '../lib/speed.js'
import { LB_TO_KG } from '../lib/recovery.ts'
import { uid, todayISO } from '../lib/format.ts'
import { REP_HOLD_MAX } from '../lib/rep-hold.ts'
import { currentLimits } from '../lib/fitness-coach/plan.js'
import { todaySnapshot } from '../lib/fitness-coach/today.js'
import { validityEnd, readCoachProfile, recordCoachEvent, hasInheritedApproval } from '../../../api/coach/core/fitness-profile.js'
import { programmeLinksValid, calendarProgramme, programmeDay, isLaterStage, hasStageDecision } from '../../../api/coach/core/rehab-programme.js'
import { attributeCalendarActivity, calendarActivityCandidates } from '../lib/fitness-coach/calendar-activity.js'
import { occurrenceLink, calendarBlockApproval } from '../lib/fitness-coach/calendar-rehab.js'
import { activitySheet } from './ActivitySheet.jsx'
import { CalendarWorkStatus } from './CalendarWorkStatus.jsx'
import { Button } from './ui.jsx'
import { rememberedMinutes } from './AdaptiveWorkout.jsx'

const newBlock = () => ({ id: uid(), label: '', cadence: 'daily', anchor: '', routineId: '', dose: null })
const newStage = () => ({ id: uid(), label: '', blocks: [newBlock()] })
function initialProgramme(prescription) {
  if (prescription?.programme) return structuredClone(prescription.programme)
  const stage = newStage()
  return { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, effectiveOn: '', activeStage: '',
    activationId: uid(), source: '', hold: true, stages: [stage], transitionRule: null }
}

function eligibleRoutines(state) {
  return state.routines.filter(r => r.prog === 'off' && r.ex?.length && r.ex.every(ex => !ex.prog || ex.prog === 'off'))
}

function levelOf(routine) {
  const matches = [...String(routine.name || '').matchAll(/\blevel\s*([123])\b/gi)]
  return matches.length === 1 ? Number(matches[0][1]) : null
}

function referenceRoutine(routine) {
  return /\b(reference|template)\b/i.test(routine.name)
}

function scheduledLevelRoutine(routine) {
  const level = levelOf(routine)
  return level && !referenceRoutine(routine) && (level === 1 || /\b(daily|alternate)\b/i.test(routine.name))
}

function routineMatchesStage(routine, stage) {
  const stageLevel = stage.level ?? levelOf({ name: stage.label })
  const routineLevel = levelOf(routine)
  return !referenceRoutine(routine) && (!stageLevel || !routineLevel || stageLevel === routineLevel)
}

function reviewLinks(state, programme) {
  return programmeLinksValid(state, programme) && programme.stages.every(stage => {
    const linked = stage.blocks.map(block => block.routineId).filter(Boolean)
    return new Set(linked).size === linked.length && linked.every(id => {
      const routine = state.routines.find(r => r.id === id)
      return routine && routineMatchesStage(routine, stage)
    })
  })
}

function levelStages(routines) {
  return [1, 2, 3].flatMap(level => {
    const candidates = routines.filter(routine => scheduledLevelRoutine(routine) && levelOf(routine) === level)
    const groups = level === 1 ? [candidates] : [
      candidates.filter(routine => /\bdaily\b/i.test(routine.name)),
      candidates.filter(routine => /\balternate\b/i.test(routine.name)),
    ]
    const blocks = groups.filter(group => group.length).map(group => {
      const routine = group.length === 1 && groups.filter(other => other.includes(group[0])).length === 1 ? group[0] : null
      return { ...newBlock(), label: routine?.name || t('Unresolved routine link'), routineId: routine?.id || '', cadence: '', ...(routine ? {} : { unresolved: true }) }
    })
    return blocks.length ? [{ id: uid(), label: t('Level {0}', level), level, blocks }] : []
  })
}

function calendarDoseSupported(routine) {
  return !!routine?.ex.length && routine.ex.every(ex => ['reps', 'time'].includes(modeOf(ex))
    && (!isOneLimb(ex.id) || ex.side === true) && !isAssisted(ex)
    && (!ex.side || modeOf(ex) !== 'reps' || (Number.isSafeInteger(ex.reps) && ex.reps % 2 === 0))
    && (!ex.repHold || (modeOf(ex) === 'reps' && Number.isInteger(ex.repHold) && ex.repHold > 0 && ex.repHold <= REP_HOLD_MAX))
    && !ex.bands?.length && !ex.pyramid?.length && !ex.backoff && !ex.intensifier
    && !(ex.repsMin != null && ex.repsMin !== ex.reps) && !(ex.setsMax > ex.sets))
}

function routineDoseDraft(state, routine) {
  return { exercises: routine.ex.map(ex => ({
    id: ex.id,
    ...(ex.side === true ? { side: true } : {}),
    ...(ex.repHold > 0 ? { repHold: ex.repHold } : {}),
    ...(Number.isSafeInteger(ex.sets) && ex.sets > 0 ? { rows: ex.sets * (ex.side && modeOf(ex) === 'time' ? 2 : 1) } : {}),
    ...(modeOf(ex) === 'reps' && Number.isSafeInteger(ex.reps) && ex.reps > 0 ? { reps: ex.reps } : {}),
    ...(modeOf(ex) === 'time' && Number.isFinite(ex.sec) && ex.sec > 0 ? { seconds: ex.sec } : {}),
    ...(Number.isFinite(ex.weight) && ex.weight >= 0 ? { kg: ex.weight * (state.unit === 'lb' ? LB_TO_KG : 1) } : {}),
  })) }
}

function describeDose(block) {
  if (block.asTolerated) return t('As tolerated')
  if (!block.dose) return t('Dose unconfirmed')
  if (block.sport) return t('{0} min', block.dose.minutes)
  return block.dose.exercises.map(ex => {
    const rows = ex.side && ex.seconds != null ? ex.rows / 2 : ex.rows
    const reps = ex.side ? ex.reps / 2 : ex.reps
    const amount = ex.reps == null ? t('{0} s', ex.seconds) : tn('{0} rep', '{0} reps', reps)
    const work = [tn('{0} set', '{0} sets', rows), ' × ', amount].join('')
    return [exerciseNameFor(exOr(ex.id)), ex.side ? t('{0} per side', work) : work,
      ...(ex.repHold ? [t('Hold {0} s each rep', ex.repHold)] : []), `${ex.kg} kg`].join(' · ')
  }).join(' · ')
}

const reviewReasons = () => ({
  'clinical-conflict': t('clinical conflict'),
  'no-transition-rule': t('no transition rule'),
  'period-not-elapsed': t('period not elapsed'),
  'unsupported-review-period': t('unsupported review period'),
  'incomplete-prescribed-work': t('incomplete prescribed work'),
  'inadequate-recovery-observations': t('inadequate recovery observations'),
  'recovery-needs-review': t('recovery needs review'),
  'tolerance-not-confirmed': t('tolerance not confirmed'),
  'next-prescription-unconfirmed': t('next prescription unconfirmed'),
  'programme-held': t('programme held'),
  'recent-activity-hold': t('recent activity hold'),
})

export function RehabProgramme({ state }) {
  const user = useStore(s => s.user)
  const { programme } = currentLimits(state, Date.now(), state.active)
  const daily = todaySnapshot(state, { minutes: rememberedMinutes(), now: Date.now(), day: todayISO() })
  const dailyProgramme = daily.programme || programme
  const transition = readCoachProfile(state, Date.now()).prescription?.transition
  const review = daily.programmeReview
  return <>
    {review && <details className="small"><summary>{review.status === 'hold' ? t('Stage review held') : t('Ready for stage review')}</summary><ul>{review.blockers.map(reason => <li key={reason}>{reviewReasons()[reason] || reason}</li>)}</ul><p>{t('{0}/{1} completed doses · {2} recovery observations', review.occurrences.filter(item => item.status === 'completed').length, review.occurrences.length, review.observations.length)}</p></details>}
    {user && programme?.stage && <div className="small">
      {transition && programme.stage.id === transition.toStage && <p>{programme.day < transition.effectiveOn ? t('Stage change to {0} scheduled for {1}.', programme.stage.label, transition.effectiveOn) : t('Stage changed to {0} under the confirmed transition rule.', programme.stage.label)}</p>}
      {['pause', 'resume', 'reverse'].filter(action => action !== 'reverse' || readCoachProfile(state, Date.now()).prescription?.transition).map(action =>
        <Button key={action} size="sm" variant="ghost" onClick={() => {
          const live = useStore.getState()
          if (live.user?.id !== user.id) return
          live.update(s => controlProgramme(s, { now: Date.now(), expectedRevision: programme.revisionId,
            epoch: Number(state.resetAt) || 0, action, id: uid() }))
        }}>{action === 'pause' ? t('Pause programme') : action === 'resume' ? t('Resume programme') : t('Reverse transition')}</Button>)}
    </div>}
    {user && review?.ruleId && <ToleranceReports review={review} state={state} user={user} />}
    {programme?.stage ? <CalendarWorkStatus programme={dailyProgramme} /> : programme && <p role="status">{t('Clinical programme needs review.')}</p>}
    {user && dailyProgramme?.occurrences.some(item => item.block.asTolerated) && <Button size="sm" variant="ghost"
      onClick={() => activitySheet({ day: todayISO(), initialSport: 'ride' })}>{t('Log an activity')}</Button>}
    {user && programme?.occurrences.map(occurrence => <CalendarActivityLink key={occurrence.id} state={state} occurrence={occurrence} user={user} />)}
  </>
}

function ToleranceReports({ review, state, user }) {
  const rule = readCoachProfile(state, Date.now()).prescription?.programme?.transitionRule
  const day = readCoachProfile(state, Date.now()).programme?.day
  const [sport, setSport] = useState('')
  const [response, setResponse] = useState('')
  const from = new Date(Date.parse(day) - rule.periodDays * 86400000).toISOString().slice(0, 10)
  const to = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10)
  if (!rule.requiredToleranceSports.length) return null
  return <details className="small"><summary>Report activity tolerance</summary>
    <p>{from} – {to}</p>
    <select aria-label="Activity" value={sport} onChange={e => setSport(e.target.value)}><option value="">Choose activity</option>{rule.requiredToleranceSports.map(item => <option key={item}>{item}</option>)}</select>
    <select aria-label="Tolerance" value={response} onChange={e => setResponse(e.target.value)}><option value="">Choose response</option><option value="yes">Tolerated</option><option value="no">Not tolerated</option><option value="unknown">Uncertain</option></select>
    <Button disabled={!sport || !response} onClick={() => {
      const live = useStore.getState()
      if (live.user?.id !== user.id) return
      live.update(s => recordTolerance(s, { revisionId: review.revisionId, sport, from, to,
        tolerated: response === 'unknown' ? null : response === 'yes' }, { id: uid(), actor: user.id, now: Date.now() }))
      setResponse('')
    }}>Save tolerance report</Button>
  </details>
}

function CalendarActivityLink({ state, occurrence, user }) {
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const candidates = calendarActivityCandidates(state, occurrence, Date.now())
  if (!candidates.length) return null
  return <div className="sb-note small">
    <label>Link a recorded cycling activity to {occurrence.block.label}
      <select value={selected} onChange={e => { setSelected(e.target.value); setError('') }}>
        <option value="">Choose recorded actual</option>
        {candidates.map(activity => <option key={activity.id} value={activity.id}>{new Date(activity.at).toLocaleString()} · {activity.min} min</option>)}
      </select>
    </label>
    <Button size="sm" disabled={!selected} onClick={() => {
      const live = useStore.getState()
      let success = false
      if (live.user?.id === user.id) live.update(s => { success = attributeCalendarActivity(s, occurrenceLink(occurrence), selected, { actor: user.id, now: Date.now() }) })
      if (!success) setError('Activity or prescription changed. Review again.')
      else setSelected('')
    }}>Confirm prescribed activity link</Button>
    {error && <p role="alert">{error}</p>}
  </div>
}

export function ProgrammeEditor({ close }) {
  const state = useStore(s => s.S)
  const profile = readCoachProfile(state, Date.now())
  const [revisions] = useState(() => profile.prescriptionRevisions)
  const [owner] = useState(() => useStore.getState().user?.id)
  const [epoch] = useState(() => Number(state.resetAt) || 0)
  const [stageEvidence, setStageEvidence] = useState('')
  const [stageAuthorised, setStageAuthorised] = useState(false)
  const [baseRevision, setBaseRevision] = useState(() => profile.conflicts.includes('prescription') ? '' : revisions[0] ?? '')
  const [draft, setDraft] = useState(() => {
    const programme = initialProgramme(profile.prescription)
    if (!hasInheritedApproval(state) && !profile.conflicts.includes('prescription')) programme.directApproval = true
    return programme
  })
  const [originalExpiry, setOriginalExpiry] = useState(() => Number.isFinite(profile.prescription?.validUntil) ? profile.prescription.validUntil : null)
  const [until, setUntil] = useState(() => originalExpiry === null ? '' : new Date(originalExpiry).toISOString().slice(0, 10))
  const [untilTime, setUntilTime] = useState(() => originalExpiry === null ? '' : new Date(originalExpiry).toISOString().slice(11, 16))
  const [dateEdited, setDateEdited] = useState(false)
  const [openEnded, setOpenEnded] = useState(() => validityEnd(profile.prescription?.validUntil, profile.prescription?.openEnded) === Infinity)
  const [preview, setPreview] = useState(null)
  const [recoveryHours, setRecoveryHours] = useState(() => profile.prescription?.maxCheckInAgeMs ? profile.prescription.maxCheckInAgeMs / 3600000 : '')
  const [error, setError] = useState('')
  const routines = eligibleRoutines(state)
  const base = profile.prescription || state.fitnessCoachEvents?.find(event => event.id === baseRevision)?.value
  const priorLimits = base?.priorLimits || base?.exercises || {}
  const priorValidUntil = base?.programme ? base.priorValidUntil : base?.validUntil
  const priorOpenEnded = base?.programme ? base.priorOpenEnded : base?.openEnded
  const retainRevision = id => {
    setBaseRevision(id)
    const selected = state.fitnessCoachEvents?.find(event => event.id === id)?.value
    const programme = initialProgramme(selected)
    if (programme.directApproval && hasInheritedApproval(state)) {
      programme.directApproval = undefined
      programme.hold = true
    }
    const expiry = Number.isFinite(selected?.validUntil) ? selected.validUntil : null
    const iso = expiry === null ? '' : new Date(expiry).toISOString()
    setDraft(programme)
    setOriginalExpiry(expiry)
    setUntil(iso.slice(0, 10))
    setUntilTime(iso.slice(11, 16))
    setOpenEnded(validityEnd(selected?.validUntil, selected?.openEnded) === Infinity)
    setDateEdited(false)
    setRecoveryHours(selected?.maxCheckInAgeMs ? selected.maxCheckInAgeMs / 3600000 : '')
    setStageEvidence('')
    setStageAuthorised(false)
    setPreview(null)
  }
  const patch = fields => {
    if (Object.hasOwn(fields, 'activeStage') || Object.hasOwn(fields, 'effectiveOn') || Object.hasOwn(fields, 'source') || Object.hasOwn(fields, 'stages')) {
      setStageEvidence('')
      setStageAuthorised(false)
    }
    setDraft(value => ({ ...value, ...fields }))
    setPreview(null)
  }
  const editStage = (index, fields) => patch({ stages: draft.stages.map((stage, i) => i === index ? { ...stage, ...fields } : stage) })
  const editBlock = (si, bi, fields) => editStage(si, {
    blocks: draft.stages[si].blocks.map((block, i) => i === bi
      ? { ...block, ...(Object.hasOwn(fields, 'dose') ? { approvedExactDose: undefined } : {}), ...fields }
      : block),
  })
  const editResponse = (si, bi, ei, block, fields) => editBlock(si, bi, { dose: {
    exercises: block.dose.exercises.map((ex, i) => {
      if (i !== ei) return ex
      const response = { ...ex.response, ...fields, action: 'exclude' }
      return { ...ex, response: response.minPain == null && response.swelling == null ? undefined : response }
    }),
  } })
  const now = Date.now()
  const validUntil = openEnded || !until ? null : !dateEdited && originalExpiry !== null ? originalExpiry : Date.parse(until + 'T' + (untilTime || '00:00') + ':00Z')
  const stageChanged = !!base?.programme?.activeStage && draft.activeStage !== base.programme.activeStage
  const needsStageDecision = !draft.hold && !!draft.activeStage && (stageChanged
    || (isLaterStage(state, draft) && !hasStageDecision(state, draft, now)))
  const newActivation = stageChanged || needsStageDecision
  const linkedRoutines = (s) => JSON.stringify([s.unit, s.routines.filter(routine =>
    draft.stages.some(stage => stage.blocks.some(block => block.routineId === routine.id)))])

  const expiry = validityEnd(validUntil, openEnded)
  const review = () => {
    if (needsStageDecision && (!draft.effectiveOn || !stageEvidence.trim() || !stageAuthorised)) {
      setError(t('Stage review held') + ' · ' + t('Completed criteria and clinician authority for stage change'))
      return
    }
    if (!reviewLinks(state, draft) || (profile.conflicts.includes('prescription') && !baseRevision)
      || (validUntil !== null && !Number.isFinite(validUntil)) || (recoveryHours !== '' && !(Number.isFinite(recoveryHours) && recoveryHours > 0))) {
      setError(t('Review the instruction source, dates, doses and routine links. Linked routines must have progression off.'))
      return
    }
    if (needsStageDecision && draft.effectiveOn > programmeDay(draft.timeZone, now)) {
      setError(t('Stage review held') + ' · ' + draft.effectiveOn)
      return
    }
    setError('')
    const programme = calendarProgramme(draft, 'preview', now, expiry, state, { stageDecision: needsStageDecision })
    const prescription = { programme: draft, validUntil, openEnded, priorLimits, priorValidUntil, priorOpenEnded,
      priorBlocks: base?.priorBlocks || base?.blocks || {} }
    const occurrences = programme.occurrences.map(item => calendarBlockApproval(item, prescription, now))
    setPreview({ ...programme, occurrences, routines: linkedRoutines(state) })
  }
  const confirm = () => {
    const current = useStore.getState()
    if (!current.user || current.user.id !== owner || (Number(current.S.resetAt) || 0) !== epoch) { setError('Profile changed. Reopen and review again.'); return }
    try {
      const id = uid()
      let savedId = revisions[0]
      current.update(s => {
        const fresh = readCoachProfile(s, Date.now())
        if (JSON.stringify(fresh.prescriptionRevisions) !== JSON.stringify(revisions)) throw new Error('Clinical records changed. Reopen and review again.')
        if (linkedRoutines(s) !== preview?.routines || !reviewLinks(s, draft)) throw new Error('Linked routines changed. Reopen and review again.')
        const base = fresh.prescription || s.fitnessCoachEvents?.find(event => event.id === baseRevision)?.value
        if (fresh.conflicts.includes('prescription') && !base) throw new Error('Review and select the clinical revision to retain.')
        const { transition, transitionEvidence, ...retained } = base || {}
        const value = { ...retained, ...(newActivation ? {} : { transition, transitionEvidence }),
            exercises: {}, validUntil, openEnded: openEnded || undefined, programme: newActivation ? { ...draft, activationId: id } : draft,
            maxCheckInAgeMs: recoveryHours === '' ? 0 : recoveryHours * 3600000,
            priorLimits: base?.priorLimits || base?.exercises || {},
            priorBlocks: base?.priorBlocks || base?.blocks || {},
            priorValidUntil: (base?.programme ? base.priorValidUntil : base?.validUntil) ?? null,
            ...((base?.programme ? base.priorOpenEnded : base?.openEnded) === true ? { priorOpenEnded: true } : {}),
            priorMaxCheckInAgeMs: (base?.programme ? base.priorMaxCheckInAgeMs : base?.maxCheckInAgeMs) ?? null,
            legacySchedule: base?.legacySchedule || { week: s.week, dayPlan: s.dayPlan, dayPlanIds: s.dayPlanIds, queue: s.queue, rotation: s.rotation, programme: s.programme } }
        if (!fresh.conflicts.includes('prescription') && JSON.stringify(value) === JSON.stringify(fresh.prescription)) return
        recordCoachEvent(s, { kind: 'prescription', id, at: Date.now(), resolves: revisions,
          provenance: { via: 'owner-confirmed-programme', actor: owner, ...(needsStageDecision ? { stageEvidence: stageEvidence.trim() } : {}) }, value })
        savedId = id
      })
      if (!readCoachProfile(useStore.getState().S, Date.now()).prescriptionRevisions.includes(savedId)) throw new Error('Programme was not saved.')
      close()
    } catch (err) { setError(err.message) }
  }
  return <div className="programme-editor">
    <h2>Rehabilitation programme</h2>
    <p className="small muted">Review confirmed instructions with your clinician. Existing routines remain available for ordinary logging.</p>
    {!profile.prescription?.programme && !profile.conflicts.includes('prescription') && routines.some(scheduledLevelRoutine)
      && draft.stages.every(stage => stage.blocks.every(block => !block.routineId && !block.sport))
      && <Button onClick={() => patch({ stages: levelStages(routines), activeStage: '', hold: true })}>{t('Link existing level routines')}</Button>}

    {profile.conflicts.includes('prescription') && <div role="alert"><p>Review the competing prescriptions before replacing them.</p>{state.fitnessCoachEvents.filter(event => revisions.includes(event.id)).map(event => <details key={event.id}><summary>{event.id}</summary><pre>{JSON.stringify(event.value, null, 2)}</pre></details>)}<label>Clinical revision to retain <select value={baseRevision} onChange={e => retainRevision(e.target.value)}><option value="">Review and choose</option>{revisions.map(id => <option key={id} value={id}>{id}</option>)}</select></label></div>}
    <details open={!profile.prescription?.programme}><summary>Clinical instructions</summary>
    <label>Clinician instruction source <input value={draft.source} onChange={e => patch({ source: e.target.value })} /></label>
    <label>Programme time zone <input value={draft.timeZone} onChange={e => patch({ timeZone: e.target.value })} /></label>
    <label>Effective date <input type="date" value={draft.effectiveOn} onChange={e => patch({ effectiveOn: e.target.value })} /></label>
    <label>{t('Review date (if supplied)')} <input type="date" value={draft.reviewOn || ''} onChange={e => patch({ reviewOn: e.target.value })} /></label>
    <label>{t('Clinician instructions and conditions')} <textarea maxLength={500} value={draft.instructions || ''} onChange={e => patch({ instructions: e.target.value })} /></label>
    <label>Valid until (UTC date) <input type="date" value={until} disabled={openEnded} onChange={e => { setUntil(e.target.value); setUntilTime(''); setDateEdited(true); setPreview(null) }} /></label>
    {until && !openEnded && <label>{t('Expiry time (UTC, defaults to midnight)')} <input type="time" value={untilTime}
      onChange={e => { setUntilTime(e.target.value); setDateEdited(true); setPreview(null) }} /></label>}
    <label><input type="checkbox" checked={openEnded} onChange={e => { setOpenEnded(e.target.checked); setUntil(''); setUntilTime(''); setDateEdited(true); setPreview(null) }} /> {t('Clinician confirms no expiry')}</label>
    <label>Confirmed recovery freshness (hours, blank if unknown) <input type="number" min="0" value={recoveryHours} onChange={e => { setRecoveryHours(e.target.value === '' ? '' : e.target.valueAsNumber); setPreview(null) }} /></label>
    </details>
    {needsStageDecision && <>
      <label>{t('Completed criteria and clinician authority for stage change')} <textarea maxLength={500} value={stageEvidence}
        onChange={e => { setStageEvidence(e.target.value); setStageAuthorised(false); setPreview(null) }} /></label>
      <label><input type="checkbox" checked={stageAuthorised} onChange={e => { setStageAuthorised(e.target.checked); setPreview(null) }} /> {t('Clinician authorised this stage')}</label>
    </>}
    <label><input type="checkbox" checked={draft.hold} onChange={e => patch({ hold: e.target.checked })} /> Hold programme</label>
    {draft.stages.map((stage, si) => <details key={stage.id} open={draft.activeStage === stage.id || draft.stages.length === 1}>
      <summary>{stage.label || 'Stage ' + (si + 1)} · {stage.blocks.length} blocks</summary>
      <label>Stage name <input value={stage.label} onChange={e => editStage(si, { label: e.target.value })} /></label>
      <label><input type="radio" name="stage" checked={draft.activeStage === stage.id} onChange={() => patch({ activeStage: stage.id })} /> Active stage</label>
      {stage.blocks.map((block, bi) => {
        const linkedRoutine = routines.find(r => r.id === block.routineId)
        const canConfirmDose = block.sport || calendarDoseSupported(linkedRoutine)
        return <details key={block.id} open={stage.blocks.length === 1}>
        <summary>{block.label || 'Block ' + (bi + 1)} · {block.dose ? 'Dose confirmed' : 'Dose unconfirmed'}</summary>
        <label>Block name <input value={block.label} onChange={e => editBlock(si, bi, { label: e.target.value })} /></label>
        <label>Routine or activity <select value={block.sport || block.routineId} onChange={e => {
          const { sport, routineId, approvedExactDose, asTolerated, unresolved, ...rest } = block
          const link = e.target.value === 'cycling' ? { sport: 'cycling' } : { routineId: e.target.value }
          const label = (!unresolved && block.label) || routines.find(r => r.id === e.target.value)?.name || t('Unresolved routine link')
          editStage(si, { blocks: stage.blocks.map((b, i) => i === bi ? { ...rest, ...link, label, dose: null, ...(!e.target.value ? { unresolved: true, allowReportedCompletion: undefined } : {}) } : b) })
        }}><option value="">{block.unresolved ? t('Unresolved routine link') : 'Choose'}</option><option value="cycling">Cycling</option>{block.routineId && !routines.some(r => r.id === block.routineId) && <option value={block.routineId}>Linked routine unavailable</option>}{routines.filter(r => r.id === block.routineId || (routineMatchesStage(r, stage) && !stage.blocks.some(b => b.id !== block.id && b.routineId === r.id))).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        {block.unresolved && <p role="status">{t('Unresolved routine link')}</p>}
        {linkedRoutine && !routineMatchesStage(linkedRoutine, stage) && <p role="alert">Review this routine link before confirming.</p>}
        {linkedRoutine && <details className="small muted"><summary>{linkedRoutine.ex.length} exercises · routine details</summary>
          <strong>{t('Routine')}: {linkedRoutine.name}</strong>
          {linkedRoutine.note && <p>{linkedRoutine.note}</p>}
          <ul>{linkedRoutine.ex.map((ex, index) => <li key={index}>{exerciseNameFor(exOr(ex.id))} · {exLine(viewTarget(state, ex.id, ex), exUnitOf(state, ex.id), speedUnitOf(state))}
            {ex.note && <div>{ex.note}</div>}</li>)}</ul>
        </details>}
        {linkedRoutine && !canConfirmDose && <p role="status">{t('This routine has targets the calendar dose cannot represent.')}</p>}
        <label>Cadence <select value={block.cadence} onChange={e => editBlock(si, bi, { cadence: e.target.value })}><option value="">Choose</option><option value="daily">Daily</option><option value="alternate">Alternate days</option></select></label>
        <label><input type="checkbox" checked={block.allowReportedCompletion === true} disabled={block.unresolved} onChange={e => editBlock(si, bi, { allowReportedCompletion: e.target.checked })} /> Clinician authorises attested completion without measured rows</label>
        <label>Independent anchor <input type="date" value={block.anchor} onChange={e => editBlock(si, bi, { anchor: e.target.value })} /></label>
        {block.sport && <label><input type="checkbox" checked={block.asTolerated === true}
          onChange={e => editBlock(si, bi, { asTolerated: e.target.checked || undefined, dose: null })} /> {t('Cycling as tolerated')}</label>}
        <label><input type="checkbox" checked={block.dose !== null} disabled={!canConfirmDose && block.dose === null}
          onChange={e => editBlock(si, bi, { dose: e.target.checked ? block.sport ? { minutes: '' } : routineDoseDraft(state, linkedRoutine) : null, asTolerated: undefined })} /> Dose confirmed</label>
        {draft.directApproval && block.routineId && block.dose && <label><input type="checkbox" checked={block.approvedExactDose === true}
          onChange={e => editBlock(si, bi, { approvedExactDose: e.target.checked })} /> {t('Clinician approves this exact dose and all limits are represented')}</label>}
        {block.dose && (block.sport ? <label>Minutes <input type="number" min="1" value={block.dose.minutes} onChange={e => editBlock(si, bi, { dose: { minutes: e.target.valueAsNumber } })} /></label> : <details><summary>Confirmed dose details</summary>{block.dose.exercises?.map((ex, ei) => <div key={ei}>
          <span>{exerciseNameFor(exOr(ex.id))}</span>
          {[
            ['rows', ex.side && ex.seconds != null ? t('{0} per side', t('Sets')) : 'Work rows', ex.side && ex.seconds != null ? 2 : 1],
            ex.seconds != null ? ['seconds', ex.side ? t('{0} per side', t('Hold seconds')) : t('Hold seconds'), 1]
              : ['reps', ex.side ? t('{0} per side', t('Reps')) : t('Reps'), ex.side ? 2 : 1],
            ...(ex.seconds == null ? [['repHold', t('Hold each rep (s)'), 1]] : []),
            ['kg', 'Load (kg)', 1],
          ].map(([key, label, scale]) => <label key={key}>{label} <input type="number" min="0" step={key === 'kg' || key === 'seconds' ? 'any' : '1'}
            value={ex[key] == null ? '' : ex[key] / scale} onChange={e => {
              const value = e.target.value === '' ? undefined : e.target.valueAsNumber * scale
              editBlock(si, bi, { dose: { exercises: block.dose.exercises.map((row, i) => i === ei ? { ...row, [key]: value } : row) } })
            }} /></label>)}
          {draft.directApproval && <details><summary>{t('Clinician symptom limits')}</summary>
            <p>{t('Hold this exercise when all specified symptoms match.')}</p>
            <label>{t('Hold at pain score or higher')} <input type="number" min="0" max="10" step="1" value={ex.response?.minPain ?? ''}
              onChange={e => editResponse(si, bi, ei, block, { minPain: e.target.value === '' ? undefined : e.target.valueAsNumber })} /></label>
            <label>{t('Hold when swelling is')} <select value={ex.response?.swelling ?? ''}
              onChange={e => editResponse(si, bi, ei, block, { swelling: e.target.value || undefined })}>
              <option value="">{t('No criterion supplied')}</option><option value="more">{t('More')}</option><option value="same">{t('Unchanged')}</option><option value="less">{t('Less')}</option>
            </select></label>
          </details>}
        </div>)}</details>)}
        <Button size="sm" onClick={() => editStage(si, { blocks: stage.blocks.filter((_, i) => i !== bi) })}>Remove block</Button>
      </details>})}
      <Button size="sm" onClick={() => editStage(si, { blocks: [...stage.blocks, newBlock()] })}>Add block</Button>
    </details>)}
    <Button size="sm" onClick={() => patch({ stages: [...draft.stages, newStage()] })}>Add stage</Button>
    <label><input type="checkbox" checked={!!draft.transitionRule} onChange={e => patch({ transitionRule: e.target.checked ? { id: uid(), fromStage: draft.activeStage, toStage: '', authorised: false, source: '', periodDays: '', minimumRecoveryObservations: '', requiredToleranceSports: [] } : null })} /> Document transition rule</label>
    {draft.transitionRule && <fieldset><legend>Transition authority</legend>
      <label>From stage <select value={draft.transitionRule.fromStage} onChange={e => patch({ transitionRule: { ...draft.transitionRule, fromStage: e.target.value } })}>{draft.stages.map(stage => <option key={stage.id} value={stage.id}>{stage.label}</option>)}</select></label>
      <label>Next stage <select value={draft.transitionRule.toStage} onChange={e => patch({ transitionRule: { ...draft.transitionRule, toStage: e.target.value } })}><option value="">Choose</option>{draft.stages.map(stage => <option key={stage.id} value={stage.id}>{stage.label}</option>)}</select></label>
      <label>Rule source <input value={draft.transitionRule.source} onChange={e => patch({ transitionRule: { ...draft.transitionRule, source: e.target.value } })} /></label>
      <label>Required completed period (days) <input type="number" min="1" value={draft.transitionRule.periodDays} onChange={e => patch({ transitionRule: { ...draft.transitionRule, periodDays: e.target.valueAsNumber } })} /></label>
      <label>Required recovery observations <input type="number" min="1" value={draft.transitionRule.minimumRecoveryObservations} onChange={e => patch({ transitionRule: { ...draft.transitionRule, minimumRecoveryObservations: e.target.valueAsNumber } })} /></label>
      {['walking', 'cycling'].map(sport => <label key={sport}><input type="checkbox" checked={draft.transitionRule.requiredToleranceSports.includes(sport)} onChange={e => patch({ transitionRule: { ...draft.transitionRule, requiredToleranceSports: e.target.checked ? [...draft.transitionRule.requiredToleranceSports, sport] : draft.transitionRule.requiredToleranceSports.filter(s => s !== sport) } })} /> {sport} tolerance required</label>)}
      <label><input type="checkbox" checked={draft.transitionRule.authorised} onChange={e => patch({ transitionRule: { ...draft.transitionRule, authorised: e.target.checked } })} /> Clinician explicitly authorises automatic transition under these conditions</label>
    </fieldset>}
    {error && <p role="alert">{error}</p>}
    <Button onClick={review}>Preview programme</Button>
    {preview && <div role="status">
      {preview.stage ? <CalendarWorkStatus programme={preview} /> : <p>{t('Current stage unconfirmed')}</p>}
      <p>{draft.source}</p>
      <p>{draft.timeZone} · {draft.effectiveOn ? draft.effectiveOn : t('Effective date unconfirmed')} · {openEnded
        ? t('Clinician confirms no expiry') : validUntil === null ? t('Validity unknown')
          : t('Valid until {0}', new Date(validUntil).toISOString().slice(0, 16).replace('T', ' ') + ' UTC')}</p>
      {draft.instructions && <p>{draft.instructions}</p>}
      {expiry !== null && now >= expiry && <p>{t('Prescription expired. Ask your clinician to review or renew it.')}</p>}
      {recoveryHours === '' && <p>{t('Check-in freshness needs clinician confirmation.')}</p>}
      {draft.stages.map(stage => <div key={stage.id}>
        <strong>{stage.label} · {stage.id === draft.activeStage ? t('Current') : t('Future stage')}</strong>
        <ul>{stage.blocks.map(block => <li key={block.id}>
          {block.label} · {block.cadence === 'daily' ? t('Every day') : block.cadence === 'alternate' ? t('Every other day') : t('Cadence unconfirmed')}
          {block.anchor && <> · {t('Anchor {0}', block.anchor)}</>} · {describeDose(block)}
        </li>)}</ul>
      </div>)}
      {draft.transitionRule && <p>{draft.transitionRule.authorised ? t('Transition authorised') : t('Transition requires approval')} · {t('{0} days', draft.transitionRule.periodDays)} · {t('{0} recovery observations', draft.transitionRule.minimumRecoveryObservations)}
        {draft.transitionRule.requiredToleranceSports.map(sport => ' · ' + (sport === 'walking' ? t('Walking') : t('Ride')))} · {draft.transitionRule.source}</p>}
      <p>{t('Confirm this matches the clinician’s instructions. Linking replaces the existing schedules for these routines and ends any fixed-week programme using them. Routines and workout history are kept, and you can still log workouts.')}</p>
      <Button onClick={confirm}>Confirm programme</Button></div>}
  </div>
}
