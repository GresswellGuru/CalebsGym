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
