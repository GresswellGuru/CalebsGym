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
import { planFromProfile } from './plan.js'
import { recordCoachEvent } from './profile.js'
import { buildCompletedWorkout } from '../finish-workout.ts'

it('a completed prescribed period and explicit tolerance yields review readiness, with corrected evidence and stale recovery holding', () => {
  const start = now - 86400000
  const state = calendarFixture(start)
  const prescription = state.fitnessCoachEvents.find(event => event.id === 'program').value
  const stage = prescription.programme.stages[0]
  stage.blocks = stage.blocks.filter(block => !block.sport)
  prescription.programme.stages.push({ ...structuredClone(stage), id: 'two' })
  prescription.programme.transitionRule = { id: 'rule', fromStage: 'one', toStage: 'two', authorised: true,
    source: 'Synthetic', periodDays: 1, minimumRecoveryObservations: 1, requiredToleranceSports: ['walking'] }
  prescription.programme.effectiveOn = '2026-11-05'
  state.fitnessCoachEvents.find(event => event.id === 'program').at = Date.parse('2026-11-05T00:00:00Z')
  const plan = planFromProfile(state, { now: start, day: '2026-11-05', minutes: 15 })
  state.workouts = [buildCompletedWorkout({ id: 'actual', d: '2026-11-05', start,
    entries: plan.entries.map(entry => ({ ...entry, sets: entry.sets.map(row => ({ ...row, done: true, at: start + 10 })) })) }, { end: start + 20 })]
  recordCoachEvent(state, { id: 'fresh', kind: 'checkIn', at: now - 100, value: { pain: 0, swelling: 'same' } })
  expect(reviewProgramme(state, now).blockers).toContain('tolerance-not-confirmed')
  expect(recordTolerance(state, { revisionId: 'program', sport: 'walking', from: '2026-11-05', to: '2026-11-05', tolerated: true }, { id: 'tolerance', actor: 'synthetic', now })).toBe(true)
  expect(reviewProgramme(state, now)).toMatchObject({ status: 'ready-for-stage-review', blockers: [], applied: false })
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
