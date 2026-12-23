import { expect, it } from 'vitest'
import { stampPut } from '../../../../api/sync-stamps.js'
import { mergeStates } from '../sync-merge.ts'
import { recordCoachEvent, readCoachProfile } from './profile.js'
import { planFromProfile } from './plan.js'

const now = Date.parse('2026-11-06T12:00:00Z')
const limits = { maxKg: 200, maxReps: 20, maxRows: 8, allowProgression: true }
const prescription = { validUntil: now + 60000, maxCheckInAgeMs: 3600000, exercises: {
  '0025': { ...limits, response: { minPain: 4, action: 'reduce', maxKg: 25 } },
  '0289': { ...limits, response: { swelling: 'more', action: 'exclude' } },
} }
const goals = [
  { exerciseIds: ['0025'], muscles: ['chest'], windowDays: 7, minimum: 1, ideal: 2, priority: 2 },
  { exerciseIds: ['0289'], muscles: ['chest'], windowDays: 7, minimum: 1, ideal: 2, priority: 1 },
]
function add(state, kind, value, id, at = now - 1000) {
  recordCoachEvent(state, { kind, value, id, at })
  return state
}
const base = () => add(add({ unit: 'kg', workouts: [], routines: [] }, 'goals', goals, 'g'), 'prescription', prescription, 'p')
const plan = state => planFromProfile(state, { now, day: '2026-11-06', minutes: 8 })

it('plans from persisted minimums, priorities and completed history', () => {
  const state = add(base(), 'checkIn', { pain: 2, swelling: 'same' }, 's')
  expect(plan(state).entries[0].id).toBe('0025')
  state.workouts.push({ id: 'w', d: '2026-11-05', start: now - 86400000, end: now - 86300000,
    entries: [{ id: '0025', sets: [{ done: true, w: 30, r: 8 }] }] })
  expect(plan(state).entries[0].id).toBe('0289')
})

it('applies clinical responses and distinguishes missing, unknown and stale observations', () => {
  const state = base()
  expect(readCoachProfile(state, now).recovery.status).toBe('missing')
  expect(plan(state).entries).toEqual([])
  add(state, 'checkIn', { pain: null, swelling: 'unknown' }, 'unknown', now - 7200000)
  expect(readCoachProfile(state, now).recovery.status).toBe('stale')
  add(state, 'checkIn', { pain: null, swelling: 'unknown' }, 'fresh')
  expect(readCoachProfile(state, now).recovery.status).toBe('unknown')
  expect(plan(state).entries).toEqual([])
  add(state, 'checkIn', { pain: 5, swelling: 'more' }, 'reported', now - 500)
  state.workouts.push({ id: 'old', d: '2026-10-20', start: now - 17 * 86400000, end: now - 16 * 86400000,
    entries: [{ id: '0025', target: { mode: 'reps', sets: 3, reps: 8 },
      sets: Array.from({ length: 3 }, () => ({ r: 8, w: 60, done: true })) }] })
  const normal = add(base(), 'checkIn', { pain: 1, swelling: 'same' }, 'normal')
  normal.workouts = state.workouts
  expect(Math.max(...plan(normal).entries[0].sets.map(row => row.w))).toBeGreaterThan(60)
  const entries = plan(state).entries
  expect(entries.map(e => e.id)).toEqual(['0025'])
  expect(entries[0].sets.every(row => row.w <= 25)).toBe(true)
  expect(entries[0].noProg).toBe(true)
})

it('records observations independently of clinical freshness and reassesses them when instructions arrive', () => {
  const state = add({ unit: 'kg', workouts: [], routines: [] }, 'goals', goals, 'g')
  add(state, 'checkIn', { pain: 2, swelling: 'same' }, 's', now - 1000)
  expect(readCoachProfile(state, now).recovery).toEqual({
    status: 'unassessed', at: now - 1000, observation: { pain: 2, swelling: 'same' },
  })
  expect(plan(state)).toMatchObject({ reason: 'approval-unavailable', entries: [] })
  add(state, 'prescription', { ...prescription, maxCheckInAgeMs: 0 }, 'no-window')
  expect(readCoachProfile(state, now).recovery.status).toBe('unassessed')
  expect(plan(state).entries).toEqual([])
  add(state, 'prescription', prescription, 'confirmed')
  expect(readCoachProfile(state, now).recovery.status).toBe('fresh')
  expect(plan(state).entries.map(entry => entry.id)).toEqual(['0025'])
  expect(readCoachProfile(state, now + 3600000).recovery.status).toBe('stale')
  expect(planFromProfile(state, { now: now + 60000, day: '2026-11-06', minutes: 8 })).toMatchObject({ reason: 'approval-unavailable', entries: [] })
})

it('requires explicit open-ended validity and preserves it across old-client omission without weakening finite expiry', () => {
  const original = add(base(), 'checkIn', { pain: 2, swelling: 'same' }, 'check')
  const confirmed = { ...prescription, validUntil: null, openEnded: true }
  add(original, 'prescription', confirmed, 'open-ended', now - 500)
  const legacy = { ...structuredClone(original), fitnessCoachEvents: undefined }
  for (const state of [JSON.parse(JSON.stringify(original)), mergeStates(original, legacy), stampPut(original, legacy, { stamped: true })]) {
    expect(readCoachProfile(state, now).prescription).toEqual(confirmed)
    expect(plan(state).entries.map(entry => entry.id)).toEqual(['0025'])
  }
  for (const value of [{ ...prescription, validUntil: null }, { ...prescription, validUntil: undefined }, { ...prescription, openEnded: true, validUntil: now }]) {
    const state = structuredClone(original)
    // Synced historical records can predate validation. They must fail closed.
    state.fitnessCoachEvents.find(event => event.id === 'open-ended').value = value
    expect(plan(state).entries).toEqual([])
  }
  const finite = add(structuredClone(original), 'prescription', { ...prescription, validUntil: now + 1 }, 'finite', now)
  expect(plan(finite).entries.length).toBeGreaterThan(0)
  expect(planFromProfile(finite, { now: now + 1, day: '2026-11-06', minutes: 8 }).entries).toEqual([])
  expect(() => add(structuredClone(original), 'prescription', { ...prescription, validUntil: null }, 'ambiguous', now)).toThrow()
  expect(() => add(structuredClone(original), 'prescription', { ...prescription, validUntil: now + 1000, openEnded: true }, 'contradictory', now)).toThrow()
})

it('retains competing edits through client merge and server PUT, then blocks planning', () => {
  const original = base()
  const left = add(structuredClone(original), 'prescription', { ...prescription, exercises: {} }, 'left')
  const right = add(structuredClone(original), 'prescription', prescription, 'right')
  const merged = mergeStates(left, right)
  expect(merged.fitnessCoachEvents).toEqual(mergeStates(right, left).fitnessCoachEvents)
  expect(merged.fitnessCoachEvents.map(event => event.id)).toEqual(['g', 'left', 'p', 'right'])
  expect(plan(merged).reason).toBe('prescription-conflict')
  expect(() => add(merged, 'prescription', prescription, 'unreviewed')).toThrow()
  recordCoachEvent(merged, { kind: 'prescription', value: prescription, id: 'reviewed', at: now, resolves: ['left', 'right'] })
  expect(readCoachProfile(merged, now).prescription).toEqual(prescription)
  const report = {}
  const stored = stampPut(left, structuredClone(right), { stamped: true, report })
  expect(stored.fitnessCoachEvents).toEqual(mergeStates(left, right).fitnessCoachEvents)
  expect(report.changed).toBe(true)
  expect(stampPut(stored, { workouts: [] }, { stamped: true }).fitnessCoachEvents).toEqual(stored.fitnessCoachEvents)
})

it('keeps distinct concurrent reports and disallows old prescriptions after a reset', () => {
  const original = base()
  const left = add(structuredClone(original), 'checkIn', { pain: 1, swelling: 'same' }, 'left')
  const right = add(structuredClone(original), 'checkIn', { pain: 7, swelling: 'more' }, 'right', now - 500)
  const merged = mergeStates(left, right)
  expect(readCoachProfile(merged, now).recovery.status).toBe('conflict')
  expect(merged.fitnessCoachEvents.filter(event => event.kind === 'checkIn')).toHaveLength(2)
  expect(plan(merged).entries).toEqual([])
  const reset = { unit: 'kg', resetAt: now, workouts: [] }
  expect(plan(mergeStates(merged, reset)).reason).toBe('approval-unavailable')
  expect(stampPut(merged, structuredClone(reset), { stamped: true }).fitnessCoachEvents).toEqual([])
  expect(stampPut(reset, structuredClone(merged), { stamped: true }).fitnessCoachEvents).toEqual([])
})

it('credits one completed workout to every linked goal once, even with repeated sets', () => {
  const state = add({ unit: 'kg', routines: [], workouts: [{
    id: 'shared', d: '2026-11-05', start: now - 86400000, end: now - 86300000,
    entries: [{ id: '0025', sets: Array.from({ length: 3 }, () => ({ done: true, w: 30, r: 8 })) }],
  }] }, 'goals', [
    { ...goals[0], ideal: 1 },
    { ...goals[1], exerciseIds: ['0025', '0289'], minimum: 2, ideal: 2 },
  ], 'g')
  add(state, 'prescription', prescription, 'p')
  add(state, 'checkIn', { pain: null, swelling: 'same' }, 'partial')
  expect(readCoachProfile(state, now).recovery.status).toBe('unknown')
  expect(plan(state).entries.map(entry => entry.id)).toEqual(['0289'])
})

it('retains a calendar programme and schedule suppression through concurrent clinical edits and legacy writes', () => {
  const original = base()
  original.routines = [{ id: 'clinical', prog: 'off', ex: [{ id: '0025' }] }, { id: 'ordinary', ex: [] }]
  original.week = { 5: ['clinical', 'ordinary'] }
  const programme = { timeZone: 'Australia/Melbourne', effectiveOn: '2026-11-06', activationId: 'activation',
    activeStage: 'first', source: 'Synthetic', hold: false, stages: [{ id: 'first', label: 'First stage', blocks: [
      { id: 'daily', label: 'Daily rehab', cadence: 'daily', anchor: '2026-11-06', routineId: 'clinical', dose: null },
    ] }] }
  const left = add(structuredClone(original), 'prescription', { ...prescription, exercises: {}, programme }, 'calendar')
  expect(left.week[5]).toEqual(['ordinary'])
  expect(plan(left).entries).toEqual([])
  expect(readCoachProfile(left, now).programme).toMatchObject({ stage: { label: 'First stage' }, occurrences: [{ status: 'held' }] })
  const old = { ...structuredClone(original), workouts: [{ id: 'old-actual', d: '2026-11-06' }], fitnessCoachEvents: undefined }
  const stored = stampPut(left, old, { stamped: true })
  expect(stored.week[5]).toEqual(['ordinary'])
  expect(stored.workouts).toContainEqual(expect.objectContaining({ id: 'old-actual' }))
  expect(readCoachProfile(stored, now).programme).toEqual(readCoachProfile(left, now).programme)
  const right = add(structuredClone(original), 'prescription', prescription, 'legacy-concurrent')
  const merged = mergeStates(left, right)
  expect(readCoachProfile(merged, now).programme.status).toBe('conflict')
  expect(merged.week[5]).toEqual(['ordinary'])
  expect(plan(merged).entries).toEqual([])
  expect(merged.routines.map(r => r.id)).toEqual(['clinical', 'ordinary'])
})

it('uses available travel equipment without changing the saved gym', () => {
  const state = add(base(), 'checkIn', { pain: 2, swelling: 'same' }, 's')
  const before = structuredClone(state)
  const request = { now, day: '2026-11-06', minutes: 8 }
  expect(planFromProfile(state, { ...request, unavailable: ['barbell'] }).entries.map(e => e.id)).toEqual(['0289'])
  expect(planFromProfile(state, { ...request, unavailable: ['bench'] })).toMatchObject({ entries: [], reason: 'equipment-unavailable' })
  expect(state).toEqual(before)
  expect(planFromProfile(state, request).entries[0].id).toBe('0025')
})

it('recommends an approved opportunity from persisted qualitative goals without a numeric target', () => {
  const state = add({ unit: 'kg', workouts: [], routines: [] }, 'prescription', { ...prescription, validUntil: now + 3600000 }, 'p')
  add(state, 'personalGoals', [{ label: 'Comfortable movement', metric: 'qualitative', exerciseIds: ['0025'], priority: 2 }], 'quality')
  add(state, 'checkIn', { pain: 0, swelling: 'same' }, 's')
  expect(plan(state).entries.map(entry => entry.id)).toEqual(['0025'])
})
