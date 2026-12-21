import { expect, it } from 'vitest'
import { coachedEditAllowed, previewWorkoutAdaptation } from './adapt.ts'
import { recordCoachEvent } from './profile.js'

const now = Date.parse('2026-11-06T12:00:00Z')
const day = '2026-11-06'
const chest = '0025', other = '0289'
const limits = { maxKg: 200, maxReps: 20, maxRows: 8 }
const actual = { r: 7, w: 24, done: true, at: now - 5000, rir: 2, note: 'synthetic actual' }

function setup() {
  const state = {
    unit: 'kg', workouts: [], routines: [], customEx: [], bodyweight: [], startFrom: 'plan',
    active: { id: 'session', coach: { minutes: 45 }, d: day, start: now - 60000, cur: 0,
      entries: [{ id: chest, sets: [actual, { r: 8, w: 25, done: false }] }] },
  }
  recordCoachEvent(state, { kind: 'goals', id: 'goal', at: now - 60000, value: [
    { exerciseIds: [chest], muscles: ['chest'], windowDays: 7, minimum: 1, ideal: 1, priority: 3 },
    { exerciseIds: [other], muscles: ['chest'], windowDays: 7, minimum: 1, ideal: 1, priority: 1 },
  ] })
  recordCoachEvent(state, { kind: 'prescription', id: 'approval', at: now - 60000, value: {
    validUntil: now + 60000, maxCheckInAgeMs: 60000, exercises: { [chest]: limits, [other]: limits },
  } })
  return state
}

it('cuts a 45-minute workout to 15 remaining minutes and uses its actuals to prioritise unmet goals', () => {
  const state = setup()
  const proposal = previewWorkoutAdaptation(state, { now, minutes: 15 })
  expect(proposal.active).toMatchObject({ id: 'session', start: now - 60000, d: day, cur: 1 })
  expect(proposal.active.entries.map(e => e.id)).toEqual([chest, other])
  expect(proposal.active.entries[0].sets).toEqual([actual])
  expect(proposal.minutes).toBeLessThan(15)
  expect(state.active.entries[0].sets).toHaveLength(2)
})

function approve(state, exercises, validUntil = now + 3600000) {
  recordCoachEvent(state, { kind: 'prescription', id: 'updated', at: now - 1000, value: {
    validUntil, maxCheckInAgeMs: 60000, exercises,
  } })
}

it('replaces unavailable kit with an independently approved exercise and keeps skips on extension', () => {
  const state = setup()
  state.active.entries[0].sets = [{ r: 8, w: 25, done: false }]
  const short = previewWorkoutAdaptation(state, { now, minutes: 3, unavailable: ['barbell'] })
  expect(short.active.entries.map(e => e.id)).toEqual([other])
  expect(short.active.entries[0].sets).toHaveLength(1)
  expect(short.minutes).toBeLessThanOrEqual(3)
  const extended = previewWorkoutAdaptation({ ...state, active: short.active }, { now, minutes: 30 })
  expect(extended.active.entries.map(e => e.id)).toEqual([other])
  expect(extended.active.entries[0].sets).toHaveLength(3)
  const skipped = previewWorkoutAdaptation({ ...state, active: extended.active }, { now, minutes: 30, skip: other })
  expect(skipped.active.entries).toEqual([])
  expect(previewWorkoutAdaptation({ ...state, active: skipped.active }, { now, minutes: 60 }).active.entries).toEqual([])
})

it('keeps historical actuals and checks reduced work and warmups against the latest symptom rule', () => {
  const state = setup()
  state.warmupAuto = 'all'
  approve(state, {
    [chest]: { ...limits, response: { action: 'exclude', swelling: 'more' } },
    [other]: { ...limits, allowProgression: true, response: { action: 'reduce', minPain: 4, maxKg: 20 } },
  })
  state.workouts.push({ id: 'past', d: '2026-10-06', start: now - 31 * 86400000, end: now - 30 * 86400000,
    entries: [{ id: other, target: { mode: 'reps', sets: 3, reps: 8 },
      sets: Array.from({ length: 3 }, () => ({ r: 8, w: 60, done: true })) }] })
  const checkIn = { id: 'symptoms', at: now, value: { pain: 6, swelling: 'more' } }
  const result = previewWorkoutAdaptation(state, { now, minutes: 30, checkIn })
  expect(result.active.entries[0].sets).toEqual([actual])
  expect(result.reduced).toBe(true)
  const replacement = result.active.entries[1]
  expect(replacement).toMatchObject({ id: other, noProg: true })
  expect(replacement.sets.some(row => row.phase === 'warmup')).toBe(true)
  expect(replacement.sets.every(row => (row.w || 0) <= 20 && row.r <= 20 && !row.done)).toBe(true)
  expect(result.checkInEvents.some(event => event.id === 'symptoms')).toBe(true)
  expect(state.fitnessCoachEvents.some(event => event.id === 'symptoms')).toBe(false)

  const expired = previewWorkoutAdaptation(state, { now: now + 3600000, minutes: 30 })
  expect(expired.reason).toBe('approval-unavailable')
  expect(expired.active.entries.map(entry => entry.sets)).toEqual([[actual]])
})

it('reports an infeasible prescribed minimum and never fills surplus time with extra sets', () => {
  const state = setup()
  state.active.entries[0].sets = [actual]
  approve(state, { [chest]: limits, [other]: { ...limits, minWorkRows: 3 } })
  const infeasible = previewWorkoutAdaptation(state, { now, minutes: 3 })
  expect(infeasible.minimumShortfalls).toBe(1)
  expect(infeasible.active.entries.map(entry => entry.sets)).toEqual([[actual]])
  const long = [15, 30, 45, 60].map(minutes => previewWorkoutAdaptation(state, { now, minutes }))
  for (const result of long) {
    expect(result.active.entries[1].sets).toHaveLength(3)
    expect(result.minutes).toBe(long[0].minutes)
  }
  expect(long[0].minutes).toBeLessThan(15)
})

it('does not chase a second weekly session inside the same workout after credit is earned', () => {
  const state = setup()
  const oldGoals = state.fitnessCoachEvents.find(event => event.kind === 'goals').value
  recordCoachEvent(state, { kind: 'goals', id: 'week', at: now - 1000,
    value: [{ ...oldGoals[0], exerciseIds: [chest, other], minimum: 2, ideal: 3 }] })
  const proposal = previewWorkoutAdaptation(state, { now, minutes: 60 })
  expect(proposal.active.entries.map(entry => entry.sets)).toEqual([[actual]])
  expect(proposal.minutes).toBe(0)
  expect(proposal.minimumShortfalls).toBe(1)
})

it('rejects progression beyond the approved load and counts logged warmups against the row cap', () => {
  const state = setup()
  state.active.entries = [{ id: other, sets: [{...actual, phase: 'warmup', w: 50, r: 5 }] }]
  state.warmupAuto = 'all'
  state.workouts.push({ id: 'past', d: '2026-10-06', start: now - 31 * 86400000, end: now - 30 * 86400000,
    entries: [{ id: other, target: { mode: 'reps', sets: 3, reps: 8 },
      sets: Array.from({ length: 3 }, () => ({ r: 8, w: 60, done: true })) }] })
  approve(state, { [other]: { ...limits, maxKg: 60, allowProgression: true } })
  const result = previewWorkoutAdaptation(state, { now, minutes: 60 })
  expect(result.active.entries).toEqual(state.active.entries)
  expect(result.reason).toBe('no-safe-session')

  recordCoachEvent(state, { kind: 'prescription', id: 'row-cap', at: now, value: {
    validUntil: now + 1000, maxCheckInAgeMs: 60000,
    exercises: { [other]: { ...limits, maxRows: 1, allowProgression: true } },
  } })
  const capped = previewWorkoutAdaptation(state, { now, minutes: 60 })
  expect(capped.active.entries).toEqual(state.active.entries)
  expect(capped.reason).toBe('no-safe-session')
})

it('preserves a partial rehabilitation dose and defers the rest after a skip or time cut', () => {
  const state = setup()
  approve(state, { [chest]: { ...limits, minWorkRows: 2,
    rehab: { startsAt: now - 3600000, intervalHours: 24, windowHours: 4, reps: 7 } },
  [other]: { ...limits, after: [chest] } })
  const short = previewWorkoutAdaptation(state, { now, minutes: 0 })
  expect(short.active.entries[0].sets).toEqual([actual])
  expect(short.rehab).toEqual([expect.objectContaining({ id: chest, status: 'partial', planned: false })])
  expect(previewWorkoutAdaptation(state, { now, minutes: 30, skip: chest }).active.entries.map(e => e.id))
    .toEqual([chest])
  const resumed = previewWorkoutAdaptation(state, { now, minutes: 30 })
  expect(resumed.active.entries.map(e => e.id)).toEqual([chest, other])
  expect(resumed.active.entries[0].sets).toEqual([actual, expect.objectContaining({ r: 7, done: false })])
  expect(resumed.rehab[0]).toMatchObject({ status: 'partial', planned: true })
})

it('rejects out-of-order ticks and edits that reduce the scheduled rep dose', () => {
  const state = setup()
  approve(state, { [chest]: { ...limits, minWorkRows: 2,
    rehab: { startsAt: now - 3600000, intervalHours: 24, windowHours: 4, reps: 7 } },
  [other]: { ...limits, after: [chest] } }, now + 5 * 3600000)
  state.active = previewWorkoutAdaptation(state, { now, minutes: 30 }).active
  const complete = (source, entry, index, changes) => {
    const next = structuredClone(source)
    Object.assign(next.active.entries[entry].sets[index], changes)
    return next
  }
  expect(coachedEditAllowed(state, complete(state, 1, 0, { done: true }), now)).toBe(false)
  expect(coachedEditAllowed(state, complete(state, 0, 1, { r: 6 }), now)).toBe(false)
  const prerequisiteDone = complete(state, 0, 1, { done: true })
  expect(coachedEditAllowed(state, prerequisiteDone, now)).toBe(true)
  expect(coachedEditAllowed(prerequisiteDone, complete(prerequisiteDone, 1, 0, { done: true }), now)).toBe(true)
  expect(coachedEditAllowed(state, prerequisiteDone, now + 4 * 3600000)).toBe(false)
})

it('can add a newly due exercise to an active workout that has yet to attempt it', () => {
  const state = setup()
  approve(state, { [chest]: limits, [other]: { ...limits, minWorkRows: 2,
    rehab: { startsAt: now - 500, intervalHours: 24, windowHours: 4, reps: 8 } } })
  const proposal = previewWorkoutAdaptation(state, { now, minutes: 30 })
  expect(proposal.active.entries.map(entry => entry.id)).toEqual([chest, other])
  expect(proposal.active.entries[1].sets).toHaveLength(2)
  expect(proposal.rehab).toEqual([expect.objectContaining({ id: other, status: 'due', planned: true })])
})

it('rebuilds a timed rehab dose with the logged hold preserved and rejects shorter open holds', () => {
  const state = setup()
  const held = { sec: 25, w: 0, done: true, at: now - 5000 }
  approve(state, { [chest]: { mode: 'time', maxKg: 0, maxSeconds: 40, maxRows: 3, minWorkRows: 2,
    rehab: { startsAt: now - 3600000, intervalHours: 24, windowHours: 4, sec: 25 } } })
  state.active.entries[0] = { id: chest, target: { mode: 'time' }, noProg: true, sets: [held] }
  const result = previewWorkoutAdaptation(state, { now, minutes: 4 })
  expect(result.active.entries[0].sets).toEqual([held, { sec: 25, w: 0, done: false }])
  expect(result.rehab[0]).toMatchObject({ status: 'partial', planned: true, completedRows: 1 })
  const preview = { ...state, active: result.active }
  const short = structuredClone(preview)
  short.active.entries[0].sets[1].sec = 24
  expect(coachedEditAllowed(preview, short, now)).toBe(false)
  const tick = structuredClone(preview)
  tick.active.entries[0].sets[1].done = true
  expect(coachedEditAllowed(preview, tick, now)).toBe(true)
})

it('continues a native unilateral pair without duplicating its logged limb', () => {
  const state = setup()
  const left = { r: 4, w: 10, done: true, rir: 2 }
  const right = { r: 4, w: 0, done: false }
  const partial = { r: 8, w: 10, done: false, sides: { L: left, R: right }, at: now - 5000 }
  approve(state, { [chest]: { ...limits, side: true, reps: 8, minWorkRows: 1, maxRows: 3 } })
  state.active.entries[0] = { id: chest, target: { mode: 'reps', side: true }, noProg: true, sets: [partial] }
  const result = previewWorkoutAdaptation(state, { now, minutes: 15 })
  expect(result.active.entries[0].sets).toHaveLength(3)
  expect(result.active.entries[0].sets[0].sides.L).toEqual(left)
  const preview = { ...state, active: result.active }
  const tick = structuredClone(preview)
  tick.active.entries[0].sets[0].sides.R.done = true
  tick.active.entries[0].sets[0].done = true
  expect(coachedEditAllowed(preview, tick, now)).toBe(true)
  const stopped = previewWorkoutAdaptation(preview, { now, minutes: 0 })
  expect(stopped.active.entries[0].sets[0].sides.L).toEqual(left)
  expect(stopped.active.coach.pausedPartialIds).toEqual([chest])
})

it('applies a clinician’s duration reduction without counting a shorter timed rehab dose', () => {
  const state = setup()
  const timed = { mode: 'time', maxKg: 0, maxSeconds: 40, maxRows: 3, sec: 25,
    response: { action: 'reduce', minPain: 4, maxSeconds: 15 } }
  approve(state, { [other]: timed })
  const checkIn = { id: 'timed-response', at: now, value: { pain: 5, swelling: 'same' } }
  const reduced = previewWorkoutAdaptation(state, { now, minutes: 15, checkIn })
  expect(reduced.active.entries[1].sets.map(row => row.sec)).toEqual([15, 15, 15])
  expect(reduced.reduced).toBe(true)
  recordCoachEvent(state, { kind: 'prescription', id: 'scheduled-hold', at: now, value: {
    validUntil: now + 3600000, maxCheckInAgeMs: 60000, exercises: { [other]: { ...timed, minWorkRows: 2,
      rehab: { startsAt: now - 3600000, intervalHours: 24, windowHours: 4, sec: 25 },
    } },
  } })
  const deferred = previewWorkoutAdaptation(state, { now, minutes: 15, checkIn })
  expect(deferred.active.entries.map(entry => entry.id)).toEqual([chest])
  expect(deferred.rehab[0]).toMatchObject({ status: 'deferred', planned: false })
})

it('keeps the approved opposite limb when adapting a left/right timed dose', () => {
  const state = setup()
  const left = { sec: 20, w: 0, side: 'L', done: true, at: now - 5000 }
  approve(state, { [chest]: { mode: 'time', side: true, maxKg: 0, maxSeconds: 30, maxRows: 2, minWorkRows: 2,
    rehab: { startsAt: now - 3600000, intervalHours: 24, windowHours: 4, sec: 20 } } })
  state.active.entries[0] = { id: chest, target: { mode: 'time', side: true }, noProg: true, sets: [left] }
  const result = previewWorkoutAdaptation(state, { now, minutes: 4 })
  expect(result.active.entries[0].sets).toEqual([left, { sec: 20, w: 0, side: 'R', done: false }])
  expect(result.rehab[0]).toMatchObject({ completedRows: 1, minimum: 2, planned: true })
})

it('permits actual movement observations on completed work without editing the prescribed shape', () => {
  const state = setup()
  const left = { r: 4, w: 10, done: true }, right = { r: 4, w: 10, done: false }
  state.active.entries[0] = { id: chest, target: { mode: 'reps', side: true }, noProg: true,
    sets: [{ r: 8, w: 10, done: false, sides: { L: left, R: right } }] }
  const next = structuredClone(state)
  next.active.entries[0].sets[0].sides.L.movementQuality = 'controlled'
  next.active.entries[0].sets[0].sides.L.rangeOfMotionDeg = 80
  expect(coachedEditAllowed(state, next, now)).toBe(true)
  expect(next.active.entries[0].sets[0].sides.R.movementQuality).toBeUndefined()
})
