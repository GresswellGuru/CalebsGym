import { expect, it } from 'vitest'
import { previewWorkoutAdaptation, coachedEditAllowed, coachedWorkNeedsReview } from './adapt.ts'
import { recordCoachEvent } from './profile.js'
import { planFromProfile, currentLimits } from './plan.js'
import { buildCompletedWorkout } from '../finish-workout.ts'

const now = Date.parse('2026-11-06T12:00:00Z')
const day = '2026-11-06'
import { calendarFixture as fixture } from './calendar-rehab.fixture.js'
const plan = (state, clock = now) => planFromProfile(state, { now: clock, minutes: 15, day })
it('launchable calendar dose retains occurrence attribution and completed work suppresses repeat while cycling remains due', () => {
  const state = fixture()
  const proposal = plan(state)
  expect(proposal.entries).toHaveLength(1)
  const entry = proposal.entries[0]
  expect(entry.target.calendarOccurrence).toEqual({ id: `program:activation:daily:${day}`, revisionId: 'program', activationId: 'activation', blockId: 'daily', day })
  expect(entry.sets.map(row => [row.r, row.w])).toEqual([[5, 10], [5, 10]])
  const active = { id: 'w', d: day, start: now, name: 'Synthetic', entries: [{ ...entry, sets: entry.sets.map(row => ({ ...row, done: true, at: now + 1000 })) }] }
  state.workouts = [buildCompletedWorkout(active, { end: now + 2000 })]
  expect(plan(state, now + 3000).entries).toEqual([])
  expect(currentLimits(state, now + 3000).programme.occurrences.map(o => [o.blockId, o.status])).toEqual([['daily', 'completed'], ['cycle', 'due']])
})

it('credits explicitly linked legacy straight sets only within a verified workout window', () => {
  const state = fixture()
  const entry = plan(state).entries[0]
  const workout = { id: 'legacy', d: day, start: now, end: now + 1000,
    entries: [{ ...entry, sets: [{ done: true, r: 5, w: 10 }, { done: true, r: 5, w: 10 }] }] }
  state.workouts = [workout]
  const after = now + 2000
  const progress = () => currentLimits(state, after).programme.occurrences[0]
  expect(progress()).toMatchObject({ status: 'completed', exercises: [{ completedRows: 2 }] })
  workout.start = Date.parse(day) - 1
  expect(progress().status).toBe('held')
  workout.start = now
  state.fitnessCoachEvents.find(event => event.id === 'program').value.priorValidUntil = now + 500
  expect(progress().status).toBe('held')
})

it('plans unilateral repetitions with the prescribed hold and credits only matching work on both sides', () => {
  const state = fixture()
  const event = state.fitnessCoachEvents.find(item => item.id === 'program')
  event.value.priorLimits['0025'] = { maxKg: 10, maxRows: 2, maxReps: 10, side: true, repHold: 4 }
  event.value.programme.stages[0].blocks[0].dose.exercises[0] = { id: '0025', rows: 2, reps: 10, kg: 10, side: true, repHold: 4 }
  const entry = plan(state).entries[0]
  expect(entry?.target).toMatchObject({ side: true, repHold: 4 })
  expect(entry.sets.map(row => [row.sides.L.r, row.sides.R.r])).toEqual([[5, 5], [5, 5]])
  const workout = { id: 'synthetic-sides', d: day, start: now, end: now + 1000,
    entries: [{ ...entry, sets: entry.sets.map(row => ({ ...row, done: true, at: now + 500,
      sides: { L: { ...row.sides.L, done: true, at: now + 250 }, R: { ...row.sides.R, done: true, at: now + 500 } } })) }] }
  state.workouts = [workout]
  const progress = () => currentLimits(state, now + 2000).programme.occurrences[0]
  expect(progress().status).toBe('completed')
  const actual = workout.entries[0].sets[0]
  actual.repHold = 3
  expect(progress()).toMatchObject({ status: 'held', exercises: [{ completedRows: 1 }] })
  actual.repHold = 0
  expect(progress()).toMatchObject({ status: 'held', exercises: [{ completedRows: 1 }] })
  actual.repHold = 4
  actual.sides.L.r = 4
  actual.sides.R.r = 6
  expect(progress()).toMatchObject({ status: 'held', exercises: [{ completedRows: 1 }] })
})

it('holds unilateral work completed during a symptom hold or with unknown limb timestamps', () => {
  const state = fixture()
  const event = state.fitnessCoachEvents.find(item => item.id === 'program')
  event.value.programme.directApproval = true
  event.value.priorLimits = {}
  event.value.priorValidUntil = null
  const block = event.value.programme.stages[0].blocks[0]
  block.approvedExactDose = true
  block.dose.exercises[0] = { id: '0025', rows: 2, reps: 10, kg: 10, side: true, response: { minPain: 4, action: 'exclude' } }
  const entry = plan(state).entries[0]
  recordCoachEvent(state, { id: 'hold', kind: 'checkIn', at: now + 100, value: { pain: 4, swelling: 'same' } })
  recordCoachEvent(state, { id: 'clear', kind: 'checkIn', at: now + 300, value: { pain: 0, swelling: 'same' } })
  const sets = entry.sets.map(row => ({ ...row, done: true, at: now + 400,
    sides: { L: { ...row.sides.L, done: true, at: now + 200 }, R: { ...row.sides.R, done: true, at: now + 400 } } }))
  state.workouts = [{ id: 'synthetic-sides', d: day, start: now, end: now + 500, entries: [{ ...entry, sets }] }]
  const progress = () => currentLimits(state, now + 600).programme.occurrences[0]
  expect(progress()).toMatchObject({ status: 'held', exercises: [{ completedRows: 0 }] })
  for (const row of sets) delete row.sides.L.at
  expect(progress()).toMatchObject({ status: 'held', exercises: [{ completedRows: 0 }] })
  for (const row of sets) row.sides.L.at = now + 350
  expect(progress().status).toBe('completed')
  sets[0].sides.L = null
  expect(progress()).toMatchObject({ status: 'held', exercises: [{ completedRows: 1 }] })
})

it('counts timed holds independently for each side and rejects same-side repeats', () => {
  const state = fixture()
  const event = state.fitnessCoachEvents.find(item => item.id === 'program')
  event.value.priorLimits['0025'] = { maxKg: 10, maxRows: 4, maxSeconds: 15, side: true, mode: 'time' }
  event.value.programme.stages[0].blocks[0].dose.exercises[0] = { id: '0025', rows: 4, seconds: 15, kg: 10, side: true }
  const entry = plan(state).entries[0]
  expect(entry?.sets.map(row => [row.side, row.sec])).toEqual([['L', 15], ['R', 15], ['L', 15], ['R', 15]])
  state.workouts = [{ id: 'synthetic-timed', d: day, start: now, end: now + 1000, entries: [{ ...entry,
    sets: entry.sets.map(row => ({ ...row, done: true, at: now + 500 })) }] }]
  const progress = () => currentLimits(state, now + 2000).programme.occurrences[0]
  expect(progress().status).toBe('completed')
  state.workouts[0].entries[0].sets[1].side = 'L'
  expect(progress().status).toBe('held')
})

it('holds a directly approved exercise when its recorded symptom rule matches', () => {
  const state = fixture()
  const event = state.fitnessCoachEvents.find(item => item.id === 'program')
  event.value.programme.directApproval = true
  event.value.priorLimits = {}
  event.value.priorValidUntil = null
  const block = event.value.programme.stages[0].blocks[0]
  block.approvedExactDose = true
  block.dose.exercises[0].response = { minPain: 4, action: 'exclude' }
  expect(plan(state).entries).toHaveLength(1)
  recordCoachEvent(state, { id: 'synthetic-flare', kind: 'checkIn', at: now,
    value: { pain: 4, swelling: 'same' } })
  expect(plan(state).entries).toHaveLength(0)
  expect(currentLimits(state, now).programme.occurrences[0].reason).toBe('clinical-restriction')
})

it('plans and attributes explicitly open-ended calendar doses while retaining both independent expiry boundaries', async () => {
  const { personalHqHistory } = await import('../../../../api/coach/core/personal-hq-history.js')
  const { personalHq } = await import('../../../../api/coach/core/personal-hq.js')
  const { attributeCalendarActivity } = await import('./calendar-activity.js')
  const state = fixture()
  const value = structuredClone(state.fitnessCoachEvents.find(event => event.id === 'program').value)
  Object.assign(value, { validUntil: null, openEnded: true, priorValidUntil: null, priorOpenEnded: true })
  recordCoachEvent(state, { kind: 'prescription', id: 'confirmed-open', at: now, value })
  const restored = JSON.parse(JSON.stringify(state))
  const later = now + 1000, after = now + 12 * 60000
  const entry = plan(restored, later).entries[0]
  expect(entry.sets.map(row => [row.r, row.w])).toEqual([[5, 10], [5, 10]])
  restored.workouts = [{ id: 'actual', d: day, start: later, end: later + 200,
    entries: [{ ...entry, target: { ...entry.target, calendarOccurrence: undefined }, sets: entry.sets.map(row => ({ ...row, done: true, at: later + 100 })) }] }]
  restored.activities = { cycle: { d: day, sport: 'ride', min: 10, at: later, src: 'manual' } }
  const before = personalHqHistory(restored, { from: day, to: day }, after).body
  const occurrence = before.calendarOccurrences.find(item => item.blockId === 'daily' && item.revisionId === 'confirmed-open')
  expect(occurrence.closesAt).toBe(Date.parse('2026-11-07T00:00:00Z'))
  const { id, revisionId, activationId, blockId } = occurrence
  const result = personalHq('synthetic-test-secret').mutate(restored, { action: 'history-batch', revision: 0, requestId: 'history', operations: [{ kind: 'calendar-attribution', occurrence: { id, revisionId, activationId, blockId, day }, record: 'workout', recordId: 'actual', exerciseId: '0025' }] }, { uid: 'synthetic', actor: 'synthetic', now: after, canCorrect: true })
  expect(result.next).toBeTruthy()
  const updated = result.next
  const cycle = currentLimits(updated, after).programme.occurrences.find(item => item.blockId === 'cycle')
  expect(attributeCalendarActivity(updated, cycle, 'cycle', { actor: 'synthetic', now: after })).toBe(true)
  expect(personalHqHistory(updated, { from: day, to: day }, after).body.calendarOccurrences.filter(item => item.revisionId === 'confirmed-open').map(item => [item.blockId, item.status])).toEqual([['daily', 'completed'], ['cycle', 'completed']])
  for (const validity of [
    { validUntil: null, openEnded: false }, { validUntil: undefined, openEnded: undefined },
    { validUntil: after, openEnded: false }, { priorValidUntil: after, priorOpenEnded: false }, { priorValidUntil: null, priorOpenEnded: false },
  ]) {
    const blocked = fixture()
    Object.assign(blocked.fitnessCoachEvents.find(event => event.id === 'program').value, value, validity)
    expect(plan(blocked, after).entries).toEqual([])
    expect(currentLimits(blocked, after).programme.occurrences[0].status).toBe('held')
  }
})

it('keeps active partial work, defers finished partial work, and never catches up the missed day', () => {
  const state = fixture()
  const entry = plan(state).entries[0]
  const active = { id: 'w', d: day, start: now, coach: { minutes: 15 }, entries: [entry] }
  state.active = active
  const next = structuredClone(state)
  next.active.entries[0].sets[0] = { ...entry.sets[0], done: true, at: now + 1000 }
  expect(coachedEditAllowed(state, next, now + 1000)).toBe(true)
  expect(coachedWorkNeedsReview(next, now + 1000)).toBe(false)
  const proposal = previewWorkoutAdaptation(next, { now: now + 2000, minutes: 10 })
  expect(proposal.active.entries[0].sets.map(row => !!row.done)).toEqual([true, false])
  const short = previewWorkoutAdaptation(next, { now: now + 2000, minutes: 0 })
  expect(short.active.entries[0].sets.map(row => !!row.done)).toEqual([true])
  state.workouts = [buildCompletedWorkout(next.active, { end: now + 2000 })]
  state.active = null
  expect(currentLimits(state, now + 3000).programme.occurrences[0]).toMatchObject({ status: 'partial', exercises: [{ completedRows: 1, minimum: 2 }] })
  expect(plan(state, now + 3000).entries).toEqual([])
  const tomorrow = now + 86400000
  recordCoachEvent(state, { id: 'next-check', kind: 'checkIn', at: tomorrow - 100, value: { pain: 0, swelling: 'same' } })
  const nextPlan = plan(state, tomorrow)
  expect(nextPlan.entries[0].sets).toHaveLength(2)
  expect(nextPlan.entries[0].target.calendarOccurrence.day).toBe('2026-11-07')
  expect(nextPlan.programme.occurrences.map(o => o.blockId)).toEqual(['daily'])
})

it('holds a same-day replacement block when its exercise already has clinical actuals', () => {
  const state = fixture()
  const entry = plan(state).entries[0]
  state.workouts = [buildCompletedWorkout({ id: 'synthetic-complete', d: day, start: now,
    entries: [{ ...entry, sets: entry.sets.map(row => ({ ...row, done: true, at: now + 100 })) }] }, { end: now + 200 })]
  const revised = structuredClone(state.fitnessCoachEvents.find(event => event.id === 'program').value)
  revised.programme.stages[0].blocks[0].id = 'replacement'
  recordCoachEvent(state, { kind: 'prescription', id: 'replacement-revision', at: now + 300, value: revised })
  expect(plan(state, now + 400).entries).toEqual([])
  expect(currentLimits(state, now + 400).programme.occurrences[0]).toMatchObject({ status: 'held', reason: 'prior-revision-actual' })
})

it('holds unknown and expired prior approvals, invalidated actuals receive no credit, and revisions never reuse old evidence', () => {
  const state = fixture()
  const entry = plan(state).entries[0]
  state.workouts = [buildCompletedWorkout({ id: 'w', d: day, start: now, entries: [{ ...entry, sets: entry.sets.map(row => ({ ...row, done: true, at: now + 100 })) }] }, { end: now + 200 })]
  const classified = structuredClone(state)
  classified.workouts[0].evidence = { classification: 'test' }
  expect(currentLimits(classified, now + 300).programme.occurrences[0].status).toBe('due')
  const revised = structuredClone(state.fitnessCoachEvents.find(event => event.id === 'program').value)
  revised.programme.stages[0].blocks[0].dose.exercises[0].rows = 3
  recordCoachEvent(state, { kind: 'prescription', id: 'revised', at: now + 300, value: revised })
  expect(plan(state, now + 400).entries).toEqual([])
  expect(currentLimits(state, now + 400).programme.occurrences[0]).toMatchObject({ status: 'held', reason: 'prior-revision-actual' })
  const unknown = fixture()
  const prescription = structuredClone(unknown.fitnessCoachEvents.find(event => event.id === 'program').value)
  prescription.programme.stages[0].blocks[0].dose = null
  recordCoachEvent(unknown, { kind: 'prescription', id: 'unknown', at: now, value: prescription })
  expect(plan(unknown).entries).toEqual([])
  expect(currentLimits(unknown, now).programme.occurrences[0].status).toBe('held')
})

it('preserves occurrence attribution through a newer legacy edit and sync retry', async () => {
  const { mergeStates } = await import('../sync-merge.ts')
  const { stampPut } = await import('../../../../api/sync-stamps.js')
  const state = fixture(), entry = plan(state).entries[0]
  state.workouts = [buildCompletedWorkout({ id: 'w', d: day, start: now, entries: [{ ...entry, sets: entry.sets.map(row => ({ ...row, done: true, at: now + 100 })) }] }, { end: now + 200 })]
  const legacy = structuredClone(state)
  legacy.workouts[0]._ts = now + 300
  delete legacy.workouts[0].entries[0].target.calendarOccurrence
  delete legacy.workouts[0].entries[0].noProg
  const merged = mergeStates(state, legacy)
  const stored = stampPut(state, structuredClone(legacy), { stamped: true })
  for (const profile of [merged, stored]) {
    expect(profile.workouts[0].entries[0].target.calendarOccurrence).toEqual(entry.target.calendarOccurrence)
    expect(profile.workouts[0].entries[0].noProg).toBe(true)
    expect(currentLimits(profile, now + 400).programme.occurrences[0].status).toBe('completed')
  }
})

it('blocks a tick or replacement when the active occurrence is changed by a newer prescription', () => {
  const state = fixture()
  const entry = plan(state).entries[0]
  state.active = { id: 'w', d: day, start: now, coach: { minutes: 15 }, entries: [entry] }
  const value = structuredClone(state.fitnessCoachEvents.find(event => event.id === 'program').value)
  value.programme.stages[0].blocks[0].dose.exercises[0].kg = 12
  recordCoachEvent(state, { id: 'newer', kind: 'prescription', at: now + 100, value })
  const attempted = structuredClone(state)
  attempted.active.entries[0].sets[0].done = true
  expect(coachedEditAllowed(state, attempted, now + 200)).toBe(false)
  expect(coachedWorkNeedsReview(state, now + 200)).toBe(true)
  expect(previewWorkoutAdaptation(state, { now: now + 200, minutes: 15 }).active.entries).toEqual([])
})

it('reconciles native measured cycling only after explicit owner attribution and rejects an excessive dose', async () => {
  const { attributeCalendarActivity } = await import('./calendar-activity.js')
  const state = fixture()
  const at = now + 1000, after = now + 11 * 60000
  state.activities = { 'm-cycle': { d: day, sport: 'ride', min: 10, at, src: 'manual' } }
  const before = currentLimits(state, after).programme.occurrences.find(o => o.blockId === 'cycle')
  expect(before.status).toBe('due')
  expect(attributeCalendarActivity(state, before, 'm-cycle', { actor: 'synthetic-owner', now: after })).toBe(true)
  expect(currentLimits(state, after).programme.occurrences.find(o => o.blockId === 'cycle')).toMatchObject({ status: 'completed', actualMinutes: 10 })
  state.activities['m-cycle'].min = 15
  expect(currentLimits(state, after + 5 * 60000).programme.occurrences.find(o => o.blockId === 'cycle')).toMatchObject({ status: 'held', reason: 'dose-exceeded' })
})

it('holds linked checked work without a measured dose instead of repeating it', () => {
  const state = fixture(), entry = plan(state).entries[0]
  state.workouts = [{ id: 'ambiguous', d: day, start: now, end: now + 100, entries: [{ ...entry, sets: [{ done: true, at: now + 50 }] }] }]
  expect(currentLimits(state, now + 200).programme.occurrences[0]).toMatchObject({ status: 'held', reason: 'dose-outside-prescription' })
  expect(plan(state, now + 200).entries).toEqual([])
})

it('does not credit a held or expired cycling prescription even through a completion report', async () => {
  const { attributeCalendarActivity } = await import('./calendar-activity.js')
  const state = fixture()
  const value = structuredClone(state.fitnessCoachEvents.find(event => event.id === 'program').value)
  value.programme.hold = true
  value.programme.stages[0].blocks[1].allowReportedCompletion = true
  recordCoachEvent(state, { id: 'held', kind: 'prescription', at: now, value })
  const link = { id: `held:activation:cycle:${day}`, revisionId: 'held', activationId: 'activation', blockId: 'cycle', day }
  state.fitnessCoachEvents.push({ id: 'report', epoch: 0, at: now + 100, kind: 'hqHistorical', value: { kind: 'calendar-rehab', occurrence: link, status: 'complete' } })
  expect(currentLimits(state, now + 200).programme.occurrences.find(o => o.blockId === 'cycle')).toMatchObject({ status: 'held', reportedStatus: 'complete' })
  const expired = fixture()
  const prescription = structuredClone(expired.fitnessCoachEvents.find(event => event.id === 'program').value)
  prescription.priorValidUntil = now + 30000
  recordCoachEvent(expired, { id: 'expiry', kind: 'prescription', at: now, value: prescription })
  expired.activities = { 'm-cycle': { d: day, sport: 'ride', min: 10, at: now + 1000, src: 'manual' } }
  const occurrence = currentLimits(expired, now + 11 * 60000).programme.occurrences.find(o => o.blockId === 'cycle')
  expect(attributeCalendarActivity(expired, occurrence, 'm-cycle', { actor: 'synthetic-owner', now: now + 11 * 60000 })).toBe(false)
  expect(occurrence.status).toBe('held')
})

it('a qualitative opportunity cannot add work to a completed prescribed occurrence', () => {
  const state = fixture()
  recordCoachEvent(state, { id: 'quality', kind: 'personalGoals', at: now - 50,
    value: [{ label: 'Movement confidence', metric: 'qualitative', priority: 100, exerciseIds: ['0025'] }] })
  const entry = plan(state).entries[0]
  expect(entry.sets).toHaveLength(2)
  state.workouts = [buildCompletedWorkout({ id: 'w', d: day, start: now, entries: [{ ...entry,
    sets: entry.sets.map(row => ({ ...row, done: true, at: now + 100 })) }] }, { end: now + 200 })]
  expect(plan(state, now + 300).entries).toEqual([])
})

it('holds attributed cycling when late imported evidence contradicts matching decisions', async () => {
  const { attributeCalendarActivity } = await import('./calendar-activity.js')
  const state = fixture(), at = now + 1000, after = now + 11 * 60000
  state.activities = { manual: { d: day, sport: 'ride', min: 10, at, src: 'manual' } }
  const occurrence = currentLimits(state, after).programme.occurrences.find(o => o.blockId === 'cycle')
  expect(attributeCalendarActivity(state, occurrence, 'manual', { actor: 'owner', now: after })).toBe(true)
  state.activities.manual.distinctFrom = ['imported']
  state.activities.imported = { d: day, sport: 'ride', min: 10, at, src: 'hc', duplicateOf: 'manual' }
  expect(currentLimits(state, after).programme.occurrences.find(o => o.blockId === 'cycle')).toMatchObject({ status: 'held', reason: 'attribution-conflict' })
})
