import { eligibleEvidence, measuredWork } from '../../../../api/coach/core/evidence.js'
import { programmeDay, programmeDayBoundary, programmeExerciseIds } from '../../../../api/coach/core/rehab-programme.js'
import { activityGroups, qualifiedActivityGroups, readActivity } from '../../../../api/coach/core/manual-activity.js'
import { calendarValidityEnd, validityEnd, coachRevisionAt, historicalReports } from '../../../../api/coach/core/fitness-profile.js'
import { LB_TO_KG } from '../recovery.ts'
import { hasCompletedWork, isWarmupRow } from '../workout-model.ts'
import { isOneLimb, isAssisted } from '../exercises.ts'
import { meetsDose, withinRowBounds } from './rehab.js'

export const occurrenceLink = ({ id, revisionId, activationId, blockId, day }) => ({ id, revisionId, activationId, blockId, day })
const sameOccurrence = (a, b) => !!a && !!b && a.id === b.id && a.revisionId === b.revisionId
  && a.activationId === b.activationId && a.blockId === b.blockId && a.day === b.day
export { sameOccurrence }

const nextDayAt = (zone, day) => programmeDayBoundary(zone, new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10))

export function doseLimits(ex, prior) {
  const mode = ex.reps == null ? 'time' : 'reps'
  if (!prior || isOneLimb(ex.id) || isAssisted(ex.id) || prior.side === true || prior.minAssistanceKg != null || prior.repHold != null
    || (prior.mode && prior.mode !== mode) || !(prior.maxKg >= ex.kg)
    || !Number.isInteger(prior.maxRows) || prior.maxRows < ex.rows || (prior.minWorkRows != null && !(ex.rows >= prior.minWorkRows))
    || (mode === 'reps' ? prior.maxReps < ex.reps || !Number.isFinite(prior.maxReps) : prior.maxSeconds < ex.seconds || !Number.isFinite(prior.maxSeconds))) return null
  const { rehab, ...limits } = prior
  return { ...limits, mode, side: false, allowProgression: false, maxKg: ex.kg,
    minWorkRows: ex.rows, ...(mode === 'reps' ? { maxReps: ex.reps, reps: ex.reps } : { maxSeconds: ex.seconds, sec: ex.seconds }) }
}

const measuredKg = (row, unit) => Number.isFinite(row.w) ? row.w * (unit === 'lb' ? LB_TO_KG : 1) : null
function creditedRow(row, entry, ex, limits, unit) {
  return measuredWork(row) && meetsDose(row, ex) && withinRowBounds(row, limits, unit, entry.target)
    && measuredKg(row, unit) != null && Math.abs(measuredKg(row, unit) - ex.kg) < 1e-5
}

// Use immutable occurrence links and actual timestamps, never routine names or weekday inference.
// A partial finished attempt is deferred; only an active session may complete its remaining rows.
/** @param {import('../../types/model.ts').Workout | null} [active] */
export function calendarProgress(state, profile, now, active = null, { historical = false, evidenceNow = now, closed = false } = {}) {
  const { prescription, programme, recovery } = profile
  const value = prescription?.programme
  const available = new Map(), configured = {}, statuses = [], completedInActive = new Set()
  if (!value || !programme?.stage) return { programme, available, configured, linked: new Set(), completedInActive }
  const linked = programmeExerciseIds(state, value)
  const prior = prescription.priorLimits || {}
  if (value.stages.some(stage => stage.blocks.some(block => block.routineId && !state.routines?.some(routine => routine.id === block.routineId)))) {
    for (const [id, limits] of Object.entries(prior)) if (limits?.rehab) linked.add(id)
  }
  const current = coachRevisionAt(state, 'prescription', now)
  const precedingRevisions = new Set((state.fitnessCoachEvents || []).filter(event => event.kind === 'prescription' && event.at < current?.at).map(event => event.id))
  const priorEnd = validityEnd(prescription.priorValidUntil, prescription.priorOpenEnded)
  const exerciseEnd = calendarValidityEnd(prescription)
  const valid = priorEnd !== null && now < priorEnd && current?.id === programme.revisionId
  if (valid && programme.status === 'active') for (const [id, limits] of Object.entries(prior)) {
    if (!linked.has(id)) configured[id] = limits
    else {
      const { rehab, ...rest } = limits
      configured[id] = rest
    }
  }
  const end = nextDayAt(value.timeZone, programme.day)
  const activeCalendarObsolete = active?.entries?.some(entry => entry.target?.calendarOccurrence
    && (entry.target.calendarOccurrence.revisionId !== programme.revisionId || entry.target.calendarOccurrence.day !== programme.day))
  const occurrencesByExercise = new Map()
  for (const occurrence of programme.occurrences) for (const ex of occurrence.block.dose?.exercises || []) {
    occurrencesByExercise.set(ex.id, (occurrencesByExercise.get(ex.id) || 0) + 1)
  }
  const history = historicalReports(state)
  const reports = history.filter(report => report.kind === 'calendar-rehab')
  const links = history.filter(report => report.kind === 'calendar-attribution')
  const groups = activityGroups(state.activities)
  const activityGroupsById = new Map(groups.flatMap(group => group.map(item => [item.id, group])))
  const qualifiedIds = new Set(qualifiedActivityGroups(groups).flat().map(item => item.id))
  const identity = report => report.record === 'activity' ? activityGroupsById.get(report.recordId)?.[0]?.id ?? report.recordId : report.recordId
  const disputedLink = report => links.some(other => other.record === report.record && identity(other) === identity(report)
    && other.exerciseId === report.exerciseId && !sameOccurrence(other.occurrence, report.occurrence))
  for (const occurrence of programme.occurrences) {
    const block = occurrence.block
    const link = occurrenceLink(occurrence)
    const reported = [...new Set(reports.filter(report => sameOccurrence(report.occurrence, link)).map(report => report.status))]
    const reportedStatus = reported.length > 1 ? 'conflict' : reported[0]
    const linkConflict = links.some(report => sameOccurrence(report.occurrence, link) && (disputedLink(report) || report.record === 'activity' && !qualifiedIds.has(report.recordId)))
    const earlier = old => old?.activationId === link.activationId && old.blockId === link.blockId && old.day === link.day && precedingRevisions.has(old.revisionId)
    const priorReportedActual = reports.some(report => earlier(report.occurrence) && report.status === 'complete')
      || links.some(report => earlier(report.occurrence) && eligibleEvidence(report.record === 'activity'
        ? state.activities?.[report.recordId] : (state.workouts || []).find(workout => workout.id === report.recordId)))
    if (!block.dose || block.sport) {
      const cycleExpiry = calendarValidityEnd(prescription, true)
      const cycleValid = cycleExpiry !== null && now < cycleExpiry && current?.id === link.revisionId && occurrence.status === 'due'
      const activities = block.sport && block.dose ? links.filter(report => report.record === 'activity' && sameOccurrence(report.occurrence, link) && !disputedLink(report)).map(report => {
        const group = activityGroupsById.get(report.recordId)
        const raw = group && qualifiedIds.has(report.recordId) ? state.activities?.[report.recordId] : null
        const activity = eligibleEvidence(raw) && readActivity(raw)
        const end = activity && (activity.end ?? (activity.at + (activity.min ?? 0) * 60000))
        return activity && activity.sport === 'ride' && activity.at >= current?.at && end <= evidenceNow && cycleExpiry !== null && end <= cycleExpiry
          && coachRevisionAt(state, 'prescription', activity.at)?.id === link.revisionId
          && coachRevisionAt(state, 'prescription', end - 1)?.id === link.revisionId
          && programmeDay(value.timeZone, activity.at) === link.day && programmeDay(value.timeZone, end - 1) === link.day ? activity.min : null
      }).filter(Number.isFinite) : []
      const actualMinutes = Math.max(0, ...activities)
      const exceeded = block.dose && actualMinutes > block.dose.minutes
      const completed = block.dose && !value.hold && !exceeded && !linkConflict && !priorReportedActual && reportedStatus !== 'conflict' && (actualMinutes === block.dose.minutes || (reportedStatus === 'complete' && block.allowReportedCompletion && cycleValid))
      const status = completed ? 'completed' : occurrence.status === 'held' || !cycleValid || exceeded || linkConflict || priorReportedActual || reportedStatus === 'conflict' ? 'held' : actualMinutes > 0 || reportedStatus === 'partial' ? 'partial'
        : reportedStatus === 'missed' ? (closed ? 'missed' : 'deferred') : reportedStatus ? 'held' : closed ? 'missed' : occurrence.status
      statuses.push({ ...occurrence, status, ...(exceeded ? { reason: 'dose-exceeded' } : linkConflict ? { reason: 'attribution-conflict' } : priorReportedActual ? { reason: 'prior-revision-actual' } : {}), ...(block.sport ? { actualMinutes } : {}), ...(reportedStatus ? { reportedStatus } : {}) })
      continue
    }
    const progress = [], candidates = []
    let invalidDose = false
    const attributionConflict = linkConflict || (state.workouts || []).some(workout => workout.calendarAttributionConflict
      && (workout.calendarAttributions || []).some(item => sameOccurrence(item.occurrence, link)))
    const priorRevisionActual = priorReportedActual || (state.workouts || []).some(workout => eligibleEvidence(workout) && (workout.entries || []).some(entry => {
      const old = entry.target?.calendarOccurrence
      return old?.activationId === link.activationId && old.blockId === link.blockId && old.day === link.day
        && precedingRevisions.has(old.revisionId) && entry.sets?.some(measuredWork)
    }))
    for (const ex of block.dose.exercises) {
      const limits = doseLimits(ex, prior[ex.id])
      if (limits && valid) configured[ex.id] = limits
      const target = { ...(ex.reps != null ? { reps: ex.reps } : { sec: ex.seconds }), weight: ex.kg / (state.unit === 'lb' ? LB_TO_KG : 1) }
      let latest = -Infinity
      const attempts = []
      for (const workout of [active, ...(state.workouts || [])]) {
        if (!eligibleEvidence(workout) || workout.calendarAttributionConflict || !Number.isFinite(workout.start) || workout.start > evidenceNow
          || (workout !== active && (!Number.isFinite(workout.end) || workout.end > evidenceNow || workout.end < workout.start))) continue
        const entries = (workout.entries || []).filter(entry => entry.id === ex.id)
        const relevant = entries.filter(entry => sameOccurrence(entry.target?.calendarOccurrence, link)
          || (!entry.target?.calendarOccurrence && links.some(report => report.record === 'workout' && report.recordId === workout.id
            && report.exerciseId === entry.id && sameOccurrence(report.occurrence, link))))
        if (workout !== active && entries.some(entry => entry.sets?.some(measuredWork))) latest = Math.max(latest, workout.end)
        if (!relevant.length) continue
        const rows = relevant.flatMap(entry => (entry.sets || []).filter(row => !isWarmupRow(row) && hasCompletedWork(row)).map(row => ({ entry, row })))
        const done = limits ? rows.filter(({ entry, row }) => {
          const at = Number.isFinite(row.at) ? row.at : workout.start
          return at >= (current?.at ?? Infinity) && at <= now && exerciseEnd !== null && at < exerciseEnd && programmeDay(value.timeZone, at) === link.day
            && coachRevisionAt(state, 'prescription', at)?.id === link.revisionId && creditedRow(row, entry, ex, limits, state.unit)
        }).length : 0
        if (rows.length) {
          const invalid = !limits || rows.length > ex.rows || done !== rows.length
          attempts.push({ done, work: rows.length, active: workout === active, invalid })
          if (invalid) invalidDose = true
        }
      }
      if (attempts.reduce((sum, item) => sum + item.work, 0) > ex.rows) invalidDose = true
      const count = Math.min(ex.rows, Math.max(0, ...attempts.map(item => item.done)))
      progress.push({ exerciseId: ex.id, completedRows: count, minimum: ex.rows })
      const recoveryHours = prior[ex.id]?.rehab?.recoveryHours ?? 0
      const activeAttempt = attempts.find(item => item.active)
      if (activeAttempt?.done >= ex.rows) completedInActive.add(ex.id)
      const activeEntry = active?.entries?.find(entry => entry.id === ex.id)
      const oldRevisionOrDay = active && (activeCalendarObsolete || programmeDay(value.timeZone, active.start) !== link.day
        || (activeEntry && !sameOccurrence(activeEntry.target?.calendarOccurrence, link)))
      if (!limits || priorRevisionActual || attributionConflict || invalidDose || !valid || recovery.status !== 'fresh' || occurrence.status !== 'due' || reportedStatus
        || occurrencesByExercise.get(ex.id) !== 1 || count >= ex.rows || oldRevisionOrDay
        || !Number.isFinite(recoveryHours) || recoveryHours < 0 || now - latest < recoveryHours * 3600000
        || attempts.some(item => !item.active) || (activeAttempt && activeAttempt.done !== activeAttempt.work)) continue
      configured[ex.id] = limits
      candidates.push([ex.id, { ...ex, minimum: ex.rows, count, end, target, occurrence: link, limits }])
    }
    const completed = !value.hold && !invalidDose && !attributionConflict && reportedStatus !== 'conflict' && progress.every(ex => ex.completedRows >= ex.minimum)
    const partial = progress.some(ex => ex.completedRows > 0)
    const held = occurrence.status === 'held' || !valid || (!historical && recovery.status !== 'fresh') || priorRevisionActual || attributionConflict || invalidDose
      || block.dose.exercises.some(ex => occurrencesByExercise.get(ex.id) !== 1 || !doseLimits(ex, prior[ex.id]))
    const status = completed ? 'completed' : reportedStatus === 'complete' && block.allowReportedCompletion && !held ? 'completed'
      : held ? 'held' : reportedStatus === 'missed' ? (closed ? 'missed' : 'deferred') : partial || reportedStatus === 'partial' ? 'partial' : reportedStatus ? 'held' : closed ? 'missed' : candidates.length || historical ? 'due' : 'deferred'
    statuses.push({ ...occurrence, status, ...(priorRevisionActual ? { reason: 'prior-revision-actual' } : attributionConflict ? { reason: 'attribution-conflict' } : invalidDose ? { reason: 'dose-outside-prescription' } : {}), exercises: progress, ...(reportedStatus ? { reportedStatus } : {}) })
    if (!priorRevisionActual && !attributionConflict && !invalidDose) for (const candidate of candidates) available.set(...candidate)
  }
  return { programme: { ...programme, occurrences: statuses }, available, configured, linked, completedInActive }
}
