import { readCoachProfile, recordCoachEvent } from './profile.js'
import { reviewProgramme } from './programme-review.js'
import { evidenceFingerprint } from './transition-evidence.js'
import { programmeDay } from '../../../../api/coach/core/rehab-programme.js'

export function applyProgrammeTransition(state, { now, expectedRevision, epoch, synced, explicitApproval = false }) {
  const held = reason => ({ applied: false, reason })
  if (!synced || epoch !== (Number(state.resetAt) || 0)) return held('sync-required')
  const existing = (state.fitnessCoachEvents || []).find(event => event.kind === 'prescription'
    && event.epoch === epoch && event.value?.transition?.fromRevision === expectedRevision)
  if (existing) return existing.value.transition
  const profile = readCoachProfile(state, now)
  if (profile.prescriptionRevisions.length !== 1 || profile.prescriptionRevisions[0] !== expectedRevision) return held('stale-revision')
  const review = reviewProgramme(state, now)
  if (review?.status !== 'ready-for-stage-review' || (!review.authorised && !explicitApproval)) return held('review-required')
  const prescription = structuredClone(profile.prescription)
  const effectiveOn = new Date(Date.parse(programmeDay(prescription.programme.timeZone, now)) + 86400000).toISOString().slice(0, 10)
  const activationId = 'transition-' + expectedRevision
  const transition = { applied: true, fromRevision: expectedRevision, fromStage: review.stage, toStage: review.nextStage,
    ruleId: review.ruleId, at: now, effectiveOn, activationId, occurrenceIds: review.occurrences.map(item => item.id),
    observationIds: review.observations.map(item => item.id), reviewStartsOn: review.occurrences.map(item => item.day).sort()[0], toleranceIds: review.tolerance.map(item => item.id) }
  prescription.programme.activeStage = review.nextStage
  prescription.programme.effectiveOn = effectiveOn
  prescription.programme.activationId = activationId
  prescription.transition = transition
  const ids = new Set(transition.occurrenceIds)
  const links = (state.fitnessCoachEvents || []).filter(event => event.kind === 'hqHistorical' && event.value?.kind === 'calendar-attribution' && ids.has(event.value.occurrence?.id))
  prescription.transitionEvidence = {
    workouts: (state.workouts || []).filter(workout => workout.entries?.some(entry => ids.has(entry.target?.calendarOccurrence?.id))
      || links.some(event => event.value.record === 'workout' && event.value.recordId === workout.id)).map(workout => ({ id: workout.id, digest: evidenceFingerprint(workout) })),
    activities: links.filter(event => event.value.record === 'activity').map(event => ({ id: event.value.recordId, digest: evidenceFingerprint(state.activities?.[event.value.recordId]) })),
  }
  recordCoachEvent(state, { kind: 'prescription', id: activationId, at: now, value: prescription,
    provenance: { via: explicitApproval ? 'approved-transition' : 'authorised-transition' } })
  return transition
}

export function controlProgramme(state, { now, expectedRevision, epoch, action, id }) {
  const profile = readCoachProfile(state, now)
  if (epoch !== (Number(state.resetAt) || 0) || profile.prescriptionRevisions.length !== 1
    || profile.prescriptionRevisions[0] !== expectedRevision || !profile.prescription?.programme
    || !['pause', 'resume', 'reverse'].includes(action)) return false
  const prescription = structuredClone(profile.prescription)
  const programme = prescription.programme
  if (action === 'reverse') {
    const transition = prescription.transition
    if (!transition || programme.activeStage !== transition.toStage) return false
    programme.activeStage = transition.fromStage
    programme.activationId = id
    programme.effectiveOn = new Date(Date.parse(programmeDay(programme.timeZone, now)) + 86400000).toISOString().slice(0, 10)
    programme.transitionRule = null
  }
  programme.hold = action !== 'resume'
  recordCoachEvent(state, { kind: 'prescription', id, at: now, value: prescription, provenance: { via: 'owner-stage-control', action } })
  return true
}
