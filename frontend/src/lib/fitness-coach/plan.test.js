import { expect, it } from 'vitest'
import { planWorkout } from './plan.js'

const now = Date.parse('2026-11-06T12:00:00Z')
const chest = '0025', alternate = '0289'
const state = { unit: 'kg', workouts: [], routines: [], customEx: [], bodyweight: [], startFrom: 'plan' }
const limits = { maxKg: 200, maxReps: 20, maxRows: 8 }
const request = {
  now, day: '2026-11-06', minutes: 8,
  prescription: { validUntil: now + 10000, exercises: { [chest]: limits, [alternate]: limits } },
  goals: [
    { exerciseIds: [chest], muscles: ['chest'], windowDays: 7, target: 1, priority: 2 },
    { exerciseIds: [alternate], muscles: ['chest'], windowDays: 7, target: 1, priority: 1 },
  ],
}
it('uses completed rolling coverage to change the first pick before selection', () => {
  expect(planWorkout(state, request).entries[0].id).toBe(chest)
  const workouts = [{ id: 'old', start: now - 86400000, end: now - 86300000, d: '2026-11-05',
    entries: [{ id: chest, sets: [{ r: 8, w: 20, done: true }] }] }]
  expect(planWorkout({ ...state, workouts }, request).entries[0].id).toBe(alternate)
  expect(planWorkout(state, request)).toEqual(planWorkout(state, request))
})

it('rejects expired approvals and sessions outside their final set bounds', () => {
  expect(planWorkout(state, { ...request, now: request.prescription.validUntil }).entries).toEqual([])
  const exercises = { [chest]: { ...limits, maxRows: 1 } }
  expect(planWorkout(state, { ...request, prescription: { ...request.prescription, exercises } }).entries).toEqual([])
  expect(planWorkout(state, { ...request, minutes: 1 }).entries).toEqual([])
})

it('checks the realized linear increase and the warmup rows against the prescription', () => {
  const workouts = [{ id: 'older', d: '2026-10-20', start: now - 17 * 86400000, end: now - 16 * 86400000,
    entries: [{ id: chest, target: { mode: 'reps', sets: 3, reps: 8 },
      sets: Array.from({ length: 3 }, () => ({ r: 8, w: 60, done: true })) }] }]
  const input = { ...state, workouts, warmupAuto: 'all' }
  const plan = (bounds, patch = {}) => planWorkout({ ...input, ...patch }, {
    ...request, minutes: 30, goals: request.goals.slice(0, 1),
    prescription: { ...request.prescription, exercises: { [chest]: { ...limits, allowProgression: true, ...bounds } } },
  })
  const [entry] = plan({}).entries
  expect(entry.plan.kind).toBe('up')
  expect(entry.sets.filter(row => row.phase === 'warmup').length).toBeGreaterThan(0)
  expect(Math.max(...entry.sets.map(row => row.w))).toBeGreaterThan(60)
  expect(plan({ maxKg: 60 }).entries).toEqual([])
  expect(plan({ maxRows: 3 }).entries).toEqual([])
  expect(plan({ allowProgression: false }).entries[0].plan.kind).toBe('off')
})

const hour = 3600000
const scheduled = {
  ...limits, minWorkRows: 2,
  rehab: { startsAt: now - 3 * hour, intervalHours: 24, windowHours: 6, recoveryHours: 20, reps: 8 },
}
const rehabPlan = (input = state, options = {}, exercises = { [chest]: limits, [alternate]: scheduled }) =>
  planWorkout(input, { ...request, ...options, prescription: { ...request.prescription, validUntil: (options.now ?? now) + hour, exercises } })

it('prioritises due rehab without a goal and flags a dose that cannot fit', () => {
  const proposal = rehabPlan(state, { goals: request.goals.slice(0, 1), minutes: 7 })
  expect(proposal.entries.map(e => e.id)).toEqual([alternate])
  expect(proposal.entries[0].sets.map(row => row.r)).toEqual([8, 8])
  expect(rehabPlan(state, { minutes: 2 }).rehab).toContainEqual(expect.objectContaining({
    id: alternate, status: 'deferred', planned: false,
  }))
})

it('uses only the current window and never makes up missed or partially completed doses', () => {
  const options = { goals: [], now: now + 48 * hour, minutes: 60 }
  const next = rehabPlan(state, options)
  expect(next.entries[0].sets).toHaveLength(2)
  expect(next.rehab.map(slot => slot.status)).toEqual(['missed', 'due'])
  for (const minutes of [15, 30, 45, 60]) {
    const proposal = rehabPlan(state, { ...options, minutes })
    expect(proposal.entries).toEqual(next.entries)
    expect(proposal.minutes).toBe(next.minutes)
  }
  const start = options.now - hour
  const log = sets => ({ ...state, workouts: [{ id: 'actual', d: '2026-11-08', start, end: start + 60000,
    entries: [{ id: alternate, sets }] }] })
  const actual = { r: 8, w: 0, done: true }
  const partial = rehabPlan(log([actual, { ...actual, r: 7 }, { ...actual, done: false }]), options)
  expect(partial.entries).toEqual([])
  expect(partial.rehab.at(-1)).toMatchObject({ status: 'partial', completedRows: 1, planned: false })
  const completed = rehabPlan(log([actual, actual]), options)
  expect(completed.entries).toEqual([])
  expect(completed.rehab.at(-1)).toMatchObject({ status: 'completed', completedRows: 2 })
  expect(rehabPlan(state, { ...options, now: now + 4 * hour }).rehab.at(-1).status).toBe('missed')
})

it('defers an open window until recovery from earlier work is complete', () => {
  const start = now - 4 * hour
  const workouts = [{ id: 'outside', start, end: start + 60000,
    entries: [{ id: alternate, sets: [{ r: 1, done: true }] }] }]
  expect(rehabPlan({ ...state, workouts }, { goals: [] }).rehab.at(-1)).toMatchObject({
    status: 'deferred', planned: false,
  })
  expect(rehabPlan(state, { now: now + 3 * hour - 60000, goals: [] }).entries).toEqual([])
})

it('requires every approved member of an explicitly referenced block before the dependent', () => {
  const prescription = { ...request.prescription, validUntil: now + hour,
    exercises: { [chest]: limits, [alternate]: { ...scheduled, afterBlocks: ['primer'] } },
    blocks: { primer: { exercises: [chest] } },
  }
  const input = { ...request, goals: [], minutes: 30, prescription }
  expect(planWorkout(state, input).entries.map(entry => entry.id)).toEqual([chest, alternate])
  const invalid = { ...prescription, blocks: { primer: { exercises: [alternate] } } }
  expect(planWorkout(state, { ...input, prescription: invalid })).toMatchObject({
    reason: 'invalid-rehab-prescription', entries: [],
  })
})

it('applies a named block dependency to every exercise in the dependent block', () => {
  const prescription = { ...request.prescription, validUntil: now + hour,
    exercises: { [chest]: limits, [alternate]: scheduled },
    blocks: { primer: { exercises: [chest] }, rehab: { exercises: [alternate], after: ['primer'] } },
  }
  const proposal = planWorkout(state, { ...request, goals: [], minutes: 30, prescription })
  expect(proposal.entries.map(entry => entry.id)).toEqual([chest, alternate])
})
