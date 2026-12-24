import { applyProgrammeTransition, controlProgramme } from './programme-transition.js'
import { expect, it } from 'vitest'
import { calendarFixture } from './calendar-rehab.fixture.js'
import { reviewProgramme } from './programme-review.js'

const now = Date.parse('2026-11-06T12:00:00Z')
it('requires an explicit transition rule and never mutates the programme', () => {
  const state = calendarFixture(now)
  const original = structuredClone(state)
  expect(reviewProgramme(state, now)).toMatchObject({ status: 'hold', blockers: ['no-transition-rule'], medicalClearance: false, applied: false })
  expect(state).toEqual(original)
})

import { recordTolerance } from './programme-review.js'
import { planFromProfile, currentLimits } from './plan.js'
import { recordCoachEvent } from './profile.js'
import { buildCompletedWorkout } from '../finish-workout.ts'
import { attributeCalendarActivity } from './calendar-activity.js'

it.each([false, true])('a completed prescribed period yields review readiness with finite/open-ended validity (%s)', openEnded => {
  const start = now - 86400000
  const state = calendarFixture(start)
  const prescription = state.fitnessCoachEvents.find(event => event.id === 'program').value
  if (openEnded) Object.assign(prescription, { validUntil: null, openEnded: true, priorValidUntil: null, priorOpenEnded: true })
  const stage = prescription.programme.stages[0]
  prescription.programme.stages.push({ ...structuredClone(stage), id: 'two' })
  prescription.programme.transitionRule = { id: 'rule', fromStage: 'one', toStage: 'two', authorised: true,
    source: 'Synthetic', periodDays: 1, minimumRecoveryObservations: 1, requiredToleranceSports: ['walking'] }
  prescription.programme.effectiveOn = '2026-11-05'
  state.fitnessCoachEvents.find(event => event.id === 'program').at = Date.parse('2026-11-05T00:00:00Z')
  const plan = planFromProfile(state, { now: start, day: '2026-11-05', minutes: 15 })
  state.workouts = [buildCompletedWorkout({ id: 'actual', d: '2026-11-05', start,
    entries: plan.entries.map(entry => ({ ...entry, sets: entry.sets.map(row => ({ ...row, done: true, at: start + 10 })) })) }, { end: start + 20 })]
  state.activities = { cycle: { d: '2026-11-05', sport: 'ride', min: 10, at: start + 1000, src: 'manual' } }
  const afterRide = start + 11 * 60000
  const cycle = currentLimits(state, afterRide).programme.occurrences.find(item => item.blockId === 'cycle')
  expect(attributeCalendarActivity(state, cycle, 'cycle', { actor: 'synthetic', now: afterRide })).toBe(true)
  recordCoachEvent(state, { id: 'fresh', kind: 'checkIn', at: now - 100, value: { pain: 0, swelling: 'same' } })
  expect(reviewProgramme(state, now).blockers).toContain('tolerance-not-confirmed')
  expect(recordTolerance(state, { revisionId: 'program', sport: 'walking', from: '2026-11-05', to: '2026-11-05', tolerated: true }, { id: 'tolerance', actor: 'synthetic', now })).toBe(true)
  expect(reviewProgramme(state, now)).toMatchObject({ status: 'ready-for-stage-review', blockers: [], applied: false })
  const unknown = structuredClone(state)
  Object.assign(unknown.fitnessCoachEvents.find(event => event.id === 'program').value, { validUntil: null, openEnded: false })
  expect(applyProgrammeTransition(unknown, { now, expectedRevision: 'program', epoch: 0, synced: true }).applied).toBe(false)
  const priorExpired = structuredClone(state)
  Object.assign(priorExpired.fitnessCoachEvents.find(event => event.id === 'program').value, { priorValidUntil: now, priorOpenEnded: false })
  expect(applyProgrammeTransition(priorExpired, { now, expectedRevision: 'program', epoch: 0, synced: true }).applied).toBe(false)
  const clinicallyPermitted = structuredClone(state)
  clinicallyPermitted.fitnessCoachEvents.find(event => event.id === 'program').value.priorLimits['0025'].response = { minPain: 4, action: 'exclude' }
  clinicallyPermitted.fitnessCoachEvents.find(event => event.id === 'check').value.pain = 2
  clinicallyPermitted.fitnessCoachEvents.find(event => event.id === 'fresh').value.pain = 2
  expect(applyProgrammeTransition(clinicallyPermitted, { now, expectedRevision: 'program', epoch: 0, synced: true }).applied).toBe(true)
  expect(currentLimits(clinicallyPermitted, now + 1).programme.status).toBe('pending')
  const candidate = structuredClone(state)
  candidate.workouts.push({ id: 'unrelated', evidence: { classification: 'invalid' }, entries: [] })
  const transition = applyProgrammeTransition(candidate, { now, expectedRevision: 'program', epoch: 0, synced: true })
  expect(transition).toMatchObject({ applied: true, fromStage: 'one', toStage: 'two' })
  expect(applyProgrammeTransition(candidate, { now, expectedRevision: 'program', epoch: 0, synced: true })).toEqual(transition)
  expect(candidate.fitnessCoachEvents.filter(event => event.kind === 'prescription')).toHaveLength(2)
  expect(applyProgrammeTransition(structuredClone(state), { now, expectedRevision: 'program', epoch: 0, synced: false }).applied).toBe(false)
  expect(applyProgrammeTransition(structuredClone(state), { now, expectedRevision: 'stale', epoch: 0, synced: true }).applied).toBe(false)
  expect(currentLimits(candidate, now + 1).programme.status).toBe('pending')
  expect(currentLimits(candidate, now + 1).programme.occurrences).toEqual([])
  const conflicted = structuredClone(candidate)
  conflicted.fitnessCoachEvents.push({ id: 'conflicting-link', kind: 'hqHistorical', epoch: 0, at: now - 1,
    value: { kind: 'calendar-attribution', record: 'workout', recordId: 'actual', exerciseId: '0025', occurrence: { id: 'other-occurrence' } } })
  expect(currentLimits(conflicted, now + 2).programme.status).toBe('held')
  const conflictedRide = structuredClone(candidate)
  conflictedRide.activities.cycle.distinctFrom = ['imported']
  conflictedRide.activities.imported = { d: '2026-11-05', sport: 'ride', min: 10, at: start + 1000, src: 'hc', duplicateOf: 'cycle' }
  expect(currentLimits(conflictedRide, now + 2).programme.status).toBe('held')
  const linkedAlias = structuredClone(candidate)
  linkedAlias.activities.imported = { d: '2026-11-05', sport: 'ride', min: 10, at: start + 1000, src: 'hc', duplicateOf: 'cycle' }
  linkedAlias.fitnessCoachEvents.push({ id: 'competing-ride', kind: 'hqHistorical', epoch: 0, at: now - 1,
    value: { kind: 'calendar-attribution', record: 'activity', recordId: 'imported', occurrence: { id: 'other-occurrence' } } })
  expect(currentLimits(linkedAlias, now + 2).programme.status).toBe('held')
  const delayedFlare = structuredClone(candidate)
  delayedFlare.fitnessCoachEvents.push({ id: 'late-flare', kind: 'checkIn', epoch: 0, at: start + 200, parents: ['check'],
    value: { pain: 5, swelling: 'more' } })
  expect(currentLimits(delayedFlare, now + 2).programme.status).toBe('held')
  const invalidated = structuredClone(candidate)
  invalidated.workouts[0].evidence = { classification: 'invalid' }
  expect(currentLimits(invalidated, now + 1).programme.status).toBe('held')
  expect(controlProgramme(candidate, { now: now + 1, expectedRevision: transition.activationId, epoch: 0, action: 'reverse', id: 'reverse' })).toBe(true)
  expect(candidate.fitnessCoachEvents.find(event => event.id === 'reverse').value.programme).toMatchObject({ activeStage: 'one', hold: true, transitionRule: null })
  expect(controlProgramme(candidate, { now: now + 2, expectedRevision: 'reverse', epoch: 0, action: 'resume', id: 'resume' })).toBe(true)
  expect(applyProgrammeTransition(candidate, { now: now + 3, expectedRevision: 'resume', epoch: 0, synced: true }).applied).toBe(false)
  const stalePrior = structuredClone(state)
  stalePrior.fitnessCoachEvents.find(event => event.id === 'program').value.priorMaxCheckInAgeMs = 50
  expect(reviewProgramme(stalePrior, now).blockers).toContain('recovery-needs-review')
  const sameDayFlare = structuredClone(state)
  const fresh = sameDayFlare.fitnessCoachEvents.find(event => event.id === 'fresh')
  fresh.value.pain = 10
  recordCoachEvent(sameDayFlare, { id: 'later', kind: 'checkIn', at: now - 10, value: { pain: 0, swelling: 'same' } })
  expect(reviewProgramme(sameDayFlare, now).blockers).toContain('recovery-needs-review')
  const flare = structuredClone(state)
  flare.fitnessCoachEvents.find(event => event.id === 'fresh').value.pain = 10
  expect(reviewProgramme(flare, now).blockers).toContain('recovery-needs-review')
  const repeated = structuredClone(state)
  const observation = repeated.fitnessCoachEvents.find(event => event.id === 'check')
  repeated.fitnessCoachEvents.push({ ...observation, id: 'conflicting-observation', value: { pain: 10, swelling: 'more' } })
  expect(reviewProgramme(repeated, now).blockers).toContain('inadequate-recovery-observations')
  const unsupported = structuredClone(state)
  unsupported.fitnessCoachEvents.find(event => event.id === 'program').value.programme.stages[1].blocks[0].dose.exercises[0].kg = 100
  expect(reviewProgramme(unsupported, now).blockers).toContain('next-prescription-unconfirmed')
  const corrected = structuredClone(state)
  corrected.workouts[0].evidence = { classification: 'invalid' }
  expect(reviewProgramme(corrected, now).blockers).toContain('incomplete-prescribed-work')
  expect(reviewProgramme(state, now + 3600000).blockers).toContain('recovery-needs-review')
  const held = structuredClone(state)
  held.fitnessCoachEvents.find(event => event.id === 'program').value.programme.hold = true
  expect(reviewProgramme(held, now).blockers).toContain('programme-held')
})

it.each(['verified', 'unverified', 'expired', 'corrected'])('reverses Level 3 to Level 2 with %s historical authority', authority => {
  const start = now - 86400000
  const state = calendarFixture(start)
  const prescription = state.fitnessCoachEvents.find(event => event.id === 'program').value
  if (authority !== 'expired') prescription.validUntil = prescription.priorValidUntil = now + 7 * 86400000
  const programme = prescription.programme
  const first = programme.stages[0]
  first.blocks = first.blocks.filter(block => !block.sport)
  programme.stages.push({ ...structuredClone(first), id: 'two', label: 'Level 2', level: 2 },
    { ...structuredClone(first), id: 'three', label: 'Level 3', level: 3 })
  programme.transitionRule = { id: 'first-rule', fromStage: 'one', toStage: 'two', authorised: true,
    source: 'Synthetic', periodDays: 1, minimumRecoveryObservations: 1, requiredToleranceSports: [] }
  state.fitnessCoachEvents.find(event => event.id === 'program').at = Date.parse('2026-11-05T00:00:00Z')

  const train = (clock, id) => {
    const day = new Date(clock).toISOString().slice(0, 10)
    const entry = planFromProfile(state, { now: clock, day, minutes: 15 }).entries[0]
    expect(entry).toBeDefined()
    state.workouts.push(buildCompletedWorkout({ id, d: day, start: clock,
      entries: [{ ...entry, sets: entry.sets.map(row => ({ ...row, done: true, at: clock + 10 })) }] }, { end: clock + 20 }))
  }
  const checkIn = (id, at) => recordCoachEvent(state, { kind: 'checkIn', id, at, value: { pain: 0, swelling: 'same' } })
  train(start, 'level-one-work')
  checkIn('review-one', now - 100)
  const firstTransition = applyProgrammeTransition(state, { now, expectedRevision: 'program', epoch: 0, synced: true })
  expect(firstTransition).toMatchObject({ applied: true, toStage: 'two' })

  const levelTwoStart = Date.parse('2026-11-07T00:00:00Z')
  const next = structuredClone(state.fitnessCoachEvents.find(event => event.id === firstTransition.activationId).value)
  next.validUntil = next.priorValidUntil = now + 7 * 86400000
  next.programme.transitionRule = { ...programme.transitionRule, id: 'second-rule', fromStage: 'two', toStage: 'three' }
  recordCoachEvent(state, { kind: 'prescription', id: 'level-two-rule', at: now + 1, value: next })
  checkIn('level-two-check', levelTwoStart)
  train(levelTwoStart + 1000, 'level-two-work')
  const secondReview = levelTwoStart + 86400000 + 1000
  checkIn('review-two', secondReview - 100)
  const secondTransition = applyProgrammeTransition(state, { now: secondReview, expectedRevision: 'level-two-rule', epoch: 0, synced: true })
  expect(secondTransition).toMatchObject({ applied: true, toStage: 'three' })

  const reverseAt = levelTwoStart + 2 * 86400000 + 1000
  const historical = state.fitnessCoachEvents.find(event => event.id === firstTransition.activationId)
  if (authority === 'unverified') delete historical.provenance
  if (authority === 'corrected') state.workouts[0].evidence = { classification: 'invalid' }

  expect(controlProgramme(state, { now: reverseAt, expectedRevision: secondTransition.activationId, epoch: 0, action: 'reverse', id: 'reverse-two' })).toBe(true)
  const resumedAt = levelTwoStart + 3 * 86400000 + 1000
  checkIn('resume-check', resumedAt - 100)
  const plan = () => planFromProfile(state, { now: resumedAt, day: '2026-11-10', minutes: 15 })
  expect(plan().entries).toHaveLength(0)
  expect(controlProgramme(state, { now: resumedAt - 1, expectedRevision: 'reverse-two', epoch: 0, action: 'resume', id: 'resume-two' })).toBe(true)
  expect(plan().programme).toMatchObject({ stage: { id: 'two' }, activationId: 'reverse-two', revisionId: 'resume-two' })
  expect(plan().entries).toHaveLength(authority === 'verified' ? 1 : 0)
  if (authority === 'corrected') expect(plan().programme.reason).toBe('transition-evidence-review')
  if (authority === 'expired' || authority === 'unverified') expect(plan().programme.reason).toBe('stage-authority-unconfirmed')
  expect(reviewProgramme(state, resumedAt).blockers).toEqual(['no-transition-rule'])
})
