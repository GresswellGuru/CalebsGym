import { canonical, mergeFitnessEvents } from './fitness-events.js'
import { calendarValidityEnd } from './fitness-profile.js'
import { validDate, offset } from './rehab-stage-review.js'

const identifier = value => typeof value === 'string' && /^[\w-]{1,80}$/.test(value)
const text = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 500
const positive = value => Number.isFinite(value) && value > 0
const uniqueIds = records => new Set(records.map(record => record?.id)).size === records.length

export function programmeDay(timeZone, now) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

function validTransition(rule, stages) {
  if (rule == null) return true
  return identifier(rule.id) && stages.some(stage => stage.id === rule.fromStage)
    && stages.some(stage => stage.id === rule.toStage) && rule.fromStage !== rule.toStage
    && typeof rule.authorised === 'boolean' && text(rule.source)
    && Number.isSafeInteger(rule.periodDays) && rule.periodDays > 0
    && Number.isSafeInteger(rule.minimumRecoveryObservations) && rule.minimumRecoveryObservations > 0
    && Array.isArray(rule.requiredToleranceSports) && rule.requiredToleranceSports.every(sport => ['walking', 'cycling'].includes(sport))
}

function validExerciseResponse(response) {
  return response == null || (response.action === 'exclude' && (response.minPain != null || response.swelling != null)
    && (response.minPain == null || (Number.isInteger(response.minPain) && response.minPain >= 0 && response.minPain <= 10))
    && (response.swelling == null || ['less', 'same', 'more'].includes(response.swelling)))
}

function validBlock(block) {
  if (!block || (block.allowReportedCompletion != null && typeof block.allowReportedCompletion !== 'boolean') || !identifier(block.id) || !text(block.label) || !(block.cadence === '' || ['daily', 'alternate'].includes(block.cadence))
    || !(block.anchor === '' || validDate(block.anchor))) return false
  if (block.unresolved === true) return !block.routineId && block.sport == null && block.dose === null
    && block.asTolerated == null && block.approvedExactDose == null && block.allowReportedCompletion !== true
  if (block.unresolved != null || !(identifier(block.routineId) && block.sport == null
      || block.sport === 'cycling' && block.routineId == null)) return false
  if (block.asTolerated != null && (typeof block.asTolerated !== 'boolean' || !block.sport || block.dose !== null)) return false
  if (block.approvedExactDose != null && (typeof block.approvedExactDose !== 'boolean' || block.sport || !block.dose)) return false
  if (block.dose === null) return true
  if (block.sport) return positive(block.dose?.minutes)
  return Array.isArray(block.dose?.exercises) && block.dose.exercises.length > 0 && uniqueIds(block.dose.exercises)
    && block.dose.exercises.every(ex => ex && identifier(ex.id) && validExerciseResponse(ex.response) && Number.isSafeInteger(ex.rows) && ex.rows > 0
      && (ex.side == null || typeof ex.side === 'boolean')
      && (ex.side !== true || (ex.reps == null ? ex.rows % 2 === 0 : ex.reps % 2 === 0))
      && (ex.repHold == null || (ex.reps != null && Number.isInteger(ex.repHold) && ex.repHold >= 1 && ex.repHold <= 120))
      && ((Number.isSafeInteger(ex.reps) && ex.reps > 0 && ex.seconds == null) || (positive(ex.seconds) && ex.reps == null)) && Number.isFinite(ex.kg) && ex.kg >= 0)
}

export function validProgramme(value) {
  try { programmeDay(value?.timeZone, 0) } catch { return false }
  return Boolean(typeof value?.timeZone === 'string' && (value.effectiveOn === '' || validDate(value.effectiveOn)) && identifier(value.activationId)
    && text(value.source) && (value.reviewOn == null || value.reviewOn === '' || validDate(value.reviewOn))
    && (value.instructions == null || (typeof value.instructions === 'string' && value.instructions.length <= 500))
    && (value.directApproval == null || typeof value.directApproval === 'boolean') && typeof value.hold === 'boolean' && Array.isArray(value.stages) && value.stages.length
    && value.stages.every(stage => stage && identifier(stage.id) && text(stage.label) && (stage.level == null || [1, 2, 3].includes(stage.level))
      && Array.isArray(stage.blocks)
      && stage.blocks.length && stage.blocks.every(validBlock) && uniqueIds(stage.blocks)) && uniqueIds(value.stages)
    && (value.activeStage === '' || value.stages.some(stage => stage.id === value.activeStage)) && validTransition(value.transitionRule, value.stages))
}

function blockLinksValid(state, block) {
  if (!block.routineId) return true
  const routine = (state.routines || []).find(item => item.id === block.routineId)
  if (!routine?.ex?.length || routine.prog !== 'off' || routine.ex.some(ex => ex.prog && ex.prog !== 'off')) return false
  if (block.dose === null) return true
  const ids = new Set(routine.ex.map(ex => ex.id))
  return ids.size === block.dose.exercises.length && block.dose.exercises.every(ex => ids.has(ex.id))
}

export function programmeLinksValid(state, value) {
  return validProgramme(value) && value.stages.every(stage => stage.blocks.every(block => blockLinksValid(state, block)))
}

export function isLaterStage(state, programme) {
  const index = programme.stages.findIndex(stage => stage.id === programme.activeStage)
  const stage = programme.stages[index]
  return index > 0 || stage?.level > 1 || /\blevel\s*[23]\b/i.test(stage?.label || '') || !!stage?.blocks.some(block =>
    state.routines?.some(routine => routine.id === block.routineId && /\blevel\s*[23]\b/i.test(routine.name)))
}

const transitionDecision = event => ['approved-transition', 'authorised-transition'].includes(event?.provenance?.via)
  && event.value?.transition?.applied === true
  && event.value.transition.toStage === event.value.programme?.activeStage

export function stageDecisionEvent(state, programme, now) {
  const events = mergeFitnessEvents(Number(state.resetAt) || 0, state.fitnessCoachEvents)
    .filter(event => event.kind === 'prescription')
  const byId = new Map(events.map(event => [event.id, event]))
  if (byId.size !== events.length) return null

  const stillValid = revision => now < (calendarValidityEnd(revision.value, true) ?? -Infinity)
  const seen = new Set()
  let inherited = false
  while (programme && !seen.has(programme.activationId)) {
    seen.add(programme.activationId)
    const event = byId.get(programme.activationId)
    const recorded = event?.value?.programme
    const stage = programme.stages.find(item => item.id === programme.activeStage)
    if (!recorded || !stage || recorded.activationId !== programme.activationId
      || recorded.activeStage !== programme.activeStage || recorded.effectiveOn !== programme.effectiveOn
      || !recorded.stages?.some(item => item.id === stage.id && item.label === stage.label && item.level === stage.level)) return null
    if (inherited && !stillValid(event)) return null
    if (transitionDecision(event) || (event.provenance?.via === 'owner-confirmed-programme'
      && typeof event.provenance.stageEvidence === 'string' && event.provenance.stageEvidence.trim())) return event

    // A reversal refers back to the revision that supplied the transition's
    // original stage. Owner stage control alone never grants stage authority.
    if (event.provenance?.via !== 'owner-stage-control' || event.provenance.action !== 'reverse'
      || !recorded.hold || recorded.transitionRule != null || event.parents?.length !== 1) return null
    const parent = byId.get(event.parents[0])
    const activationId = parent?.value?.programme?.activationId
    let origin = parent
    while (origin && origin.id !== activationId && origin.parents?.length === 1) {
      const previous = byId.get(origin.parents[0])
      if (!previous || previous.at > origin.at || previous.value?.programme?.activationId !== activationId
        || seen.has(previous.id)) return null
      seen.add(origin.id)
      origin = previous
    }
    if (origin?.id !== activationId) return null
    const transition = origin?.value?.transition
    if (!transitionDecision(origin) || parent.value.programme.activeStage !== transition.toStage
      || transition.fromStage !== recorded.activeStage || origin.parents?.length !== 1
      || origin.parents[0] !== transition.fromRevision) return null
    const source = byId.get(transition.fromRevision)
    programme = source?.value?.programme
    const previousStage = programme?.stages?.find(item => item.id === programme.activeStage)
    const revertedStage = recorded.stages.find(item => item.id === recorded.activeStage)
    if (!programme || programme.activeStage !== recorded.activeStage || programme.timeZone !== recorded.timeZone
      || !stillValid(source) || JSON.stringify(canonical(previousStage)) !== JSON.stringify(canonical(revertedStage))) return null
    inherited = true
  }
  return null
}

export function hasStageDecision(state, programme, now) {
  return !!stageDecisionEvent(state, programme, now)
}

export function calendarProgramme(value, revisionId, now, validUntil, state, { stageDecision = false } = {}) {
  if (!validProgramme(value)) return { status: 'invalid', occurrences: [] }
  const day = programmeDay(value.timeZone, now)
  const stage = value.stages.find(stage => stage.id === value.activeStage)
  const authorityUnknown = state && !stageDecision && isLaterStage(state, value) && !hasStageDecision(state, value, now)
  const reason = authorityUnknown ? 'stage-authority-unconfirmed' : validUntil == null ? 'validity-unknown'
    : !stage ? 'stage-unconfirmed' : !value.effectiveOn ? 'effective-date-unconfirmed' : null
  const status = value.hold || reason ? 'held' : day < value.effectiveOn ? 'pending' : now >= validUntil ? 'expired' : 'active'
  const occurrences = day < value.effectiveOn ? [] : (stage?.blocks || []).filter(block => {
    if (!block.cadence || !block.anchor) return false
    const days = offset(day, block.anchor)
    return days >= 0 && (block.cadence === 'daily' || days % 2 === 0)
  }).map(block => {
    const invalidLink = state && !blockLinksValid(state, block)
    const unapproved = value.directApproval === true && block.routineId && block.approvedExactDose !== true
    const held = status !== 'active' || block.dose === null || invalidLink || unapproved
    return { id: `${revisionId}:${value.activationId}:${block.id}:${day}`, blockId: block.id, block,
      day, revisionId, activationId: value.activationId, status: held ? 'held' : 'due',
      reason: status !== 'active' ? reason || status : block.unresolved ? 'unresolved-block-link' : block.asTolerated ? 'as-tolerated' : block.dose === null ? 'unknown-dose' : invalidLink ? 'invalid-block-link' : unapproved ? 'exercise-approval-unconfirmed' : null }
  })
  return { status, ...(reason ? { reason } : {}), ...(value.reviewOn ? { reviewOn: value.reviewOn } : {}), day, stage, revisionId, activationId: value.activationId, occurrences }
}

// The calendar programme owns its linked routines. Remove only their old scheduling pointers;
// routines and logged sessions remain available for ordinary user-directed actual logging.
export function suppressProgrammeSchedule(state) {
  const records = (Array.isArray(state.fitnessCoachEvents) ? state.fitnessCoachEvents : []).filter(event => event?.kind === 'prescription'
    && event.epoch === (Number(state.resetAt) || 0))
  const replaced = new Set(records.flatMap(event => Array.isArray(event.parents) ? event.parents : []))
  const current = records.filter(event => !replaced.has(event.id))
  const ids = new Set(current.flatMap(event =>
    Array.isArray(event.value?.programme?.stages) ? event.value.programme.stages.flatMap(stage =>
      Array.isArray(stage?.blocks) ? stage.blocks.map(block => block?.routineId).filter(Boolean) : []) : []))
  if (!ids.size) return false
  let changed = false
  const run = state.programmes?.[state.programme?.id]
  const runRoutines = [...(Array.isArray(run?.sequence) ? run.sequence : []), ...Object.values(run?.days || {}).flat()]
  if (state.programme && runRoutines.some(id => ids.has(id))) {
    state.programme = null
    changed = true
  }
  const without = old => {
    const list = Array.isArray(old) ? old : [old]
    const next = list.filter(id => !ids.has(id))
    if (next.length !== list.length) changed = true
    return next
  }
  for (const [day, old] of Object.entries(state.week || {})) {
    const list = without(old)
    if (list.length === (Array.isArray(old) ? old.length : 1)) continue
    state.week = { ...state.week }
    if (list.length) state.week[day] = list
    else delete state.week[day]
  }
  const from = current.filter(event => validProgramme(event.value?.programme) && Number.isFinite(event.at))
    .map(event => [event.value.programme.effectiveOn || programmeDay(event.value.programme.timeZone, event.at), programmeDay(event.value.programme.timeZone, event.at)].sort()[0]).sort()[0]
  for (const [day, old] of Object.entries(state.dayPlan || {})) {
    if (from && day < from) continue
    const existing = state.dayPlanIds?.[day]
    const list = Array.isArray(existing) && existing[0] === old ? existing : [old]
    const remaining = without(list)
    if (remaining.length === list.length) continue
    state.dayPlan = { ...state.dayPlan }
    state.dayPlanIds = { ...state.dayPlanIds }
    if (remaining.length) state.dayPlan[day] = remaining[0]
    else delete state.dayPlan[day]
    if (remaining.length > 1) state.dayPlanIds[day] = remaining
    else delete state.dayPlanIds[day]
  }
  if (Array.isArray(state.queue?.ids)) {
    const list = without(state.queue.ids)
    if (list.length !== state.queue.ids.length) state.queue = list.length ? { ...state.queue, ids: list } : null
  }
  if (Array.isArray(state.rotation?.sequence)) {
    const list = without(state.rotation.sequence)
    if (list.length !== state.rotation.sequence.length) {
      const previousAt = Number.isInteger(state.rotation.at) ? state.rotation.at : 0
      const at = state.rotation.sequence.slice(0, previousAt).filter(id => !ids.has(id)).length
      state.rotation = { ...state.rotation, sequence: list, at: list.length ? at % list.length : 0 }
    }
  }
  return changed
}

// Search the civil-day boundary in the fixed programme zone; elapsed 24-hour
// arithmetic cannot identify midnight across daylight-saving changes.
export function programmeDayBoundary(zone, day) {
  if (!validDate(day)) return null
  const center = Date.parse(day)
  let lo = center - 36 * 3600000, hi = center + 36 * 3600000
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (programmeDay(zone, mid) < day) lo = mid
    else hi = mid
  }
  return hi
}

// An older workout editor may omit the occurrence metadata it could not display.
// Restore it only to a uniquely identified original exercise entry; ambiguous
// links remain visible as a conflict and never qualify a prescription.
export function preserveCalendarAttribution(workout, ...copies) {
  if (!workout?.id) return false
  const before = JSON.stringify([workout.calendarAttributions, workout.calendarAttributionConflict,
    (workout.entries || []).map(entry => [entry.target?.calendarOccurrence, entry.noProg])])
  const candidates = [workout, ...copies].flatMap(copy => copy ? [
    ...(Array.isArray(copy.calendarAttributions) ? copy.calendarAttributions : []),
    ...(copy.entries || []).filter(entry => entry.target?.calendarOccurrence).map(entry => ({ exerciseId: entry.id, occurrence: entry.target.calendarOccurrence })),
  ] : [])
  const unique = [...new Map(candidates.filter(item => item?.exerciseId && item.occurrence?.id)
    .map(item => [JSON.stringify([item.exerciseId, item.occurrence.id, item.occurrence.revisionId, item.occurrence.activationId, item.occurrence.blockId, item.occurrence.day]), item])).values()]
  if (!unique.length) return false
  let conflict = [workout, ...copies].some(copy => copy?.calendarAttributionConflict)
  for (const exerciseId of new Set(unique.map(item => item.exerciseId))) {
    const links = unique.filter(item => item.exerciseId === exerciseId)
    const entries = (workout.entries || []).filter(entry => entry.id === exerciseId)
    if (entries.length !== 1 || links.length !== 1) { conflict = true; continue }
    const entry = entries[0]
    entry.target = { ...entry.target, calendarOccurrence: { ...links[0].occurrence } }
    entry.noProg = true
  }
  if (conflict) {
    workout.calendarAttributionConflict = true
    workout.calendarAttributions = unique
  }
  return before !== JSON.stringify([workout.calendarAttributions, workout.calendarAttributionConflict,
    (workout.entries || []).map(entry => [entry.target?.calendarOccurrence, entry.noProg])])
}

export function programmeExerciseIds(state, value) {
  return new Set(value.stages.flatMap(stage => stage.blocks.flatMap(block => {
    const routine = (state.routines || []).find(item => item.id === block.routineId)
    return [...(block.dose?.exercises || []), ...(routine?.ex || [])].map(ex => ex.id)
  })))
}
