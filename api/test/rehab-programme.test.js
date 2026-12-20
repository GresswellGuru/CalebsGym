import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recordCoachEvent, readCoachProfile } from '../coach/core/fitness-profile.js'

const routine = id => ({ id, prog: 'off', ex: [{ id: 'exercise' }] })
const routines = ['daily-routine', 'alt-routine'].map(routine)
const now = Date.parse('2026-12-31T16:00:00Z')
const programme = {
  timeZone: 'Australia/Melbourne', effectiveOn: '2026-12-28', activeStage: 'one', activationId: 'activation-one',
  source: 'Synthetic confirmed clinician instructions', hold: false,
  stages: [{ id: 'one', label: 'Stage 1', blocks: [
    { id: 'daily', label: 'Daily strengthening', routineId: 'daily-routine', cadence: 'daily', anchor: '2026-12-28', dose: null },
    { id: 'alternate', label: 'Alternate strengthening', routineId: 'alt-routine', cadence: 'alternate', anchor: '2026-12-28', dose: null },
    { id: 'cycle', label: 'Cycling', sport: 'cycling', cadence: 'alternate', anchor: '2026-12-29', dose: { minutes: 10 } },
  ] }],
}

test('persisted stage derives independent local calendar occurrences across a year boundary', () => {
  const state = { routines }
  recordCoachEvent(state, { kind: 'prescription', id: 'revision-one', at: now - 1000, value: { exercises: {}, validUntil: now + 86400000, programme } })
  const restored = JSON.parse(JSON.stringify(state))
  const { programme: today } = readCoachProfile(restored, now)
  assert.equal(today.day, '2027-01-01')
  assert.equal(today.stage.label, 'Stage 1')
  assert.deepEqual(today.occurrences.map(o => [o.blockId, o.status]), [['daily', 'held'], ['alternate', 'held']])
  assert.equal(today.occurrences[0].id, 'revision-one:activation-one:daily:2027-01-01')
  const tomorrow = readCoachProfile(restored, now + 86400000).programme
  assert.deepEqual(tomorrow.occurrences.map(o => [o.blockId, o.status]), [['daily', 'held'], ['cycle', 'held']])
})

test('programme creation removes competing fixed-week pointers but preserves routines and actuals', () => {
  const state = { week: { 1: ['daily-routine', 'ordinary'], 2: 'alt-routine' }, dayPlan: { '2027-01-01': 'daily-routine' },
    routines: [...routines, routine('ordinary')], workouts: [{ id: 'actual' }], programme: { id: 'legacy-run' }, programmes: { 'legacy-run': { days: { 1: ['daily-routine'] }, weeks: [{ t: { exercise: { pct: 80 } } }] } } }
  recordCoachEvent(state, { kind: 'prescription', id: 'p', at: now, value: { exercises: {}, validUntil: now + 86400000, programme } })
  assert.deepEqual(state.week, { 1: ['ordinary'] })
  assert.deepEqual(state.dayPlan, {})
  assert.equal(state.routines.length, 3)
  assert.equal(state.programme, null)
  assert.equal(state.programmes['legacy-run'].weeks[0].t.exercise.pct, 80)
  assert.deepEqual(state.workouts, [{ id: 'actual' }])
})

test('alternate calendar parity survives daylight saving and unknown dose remains held', () => {
  const state = { routines }
  const value = structuredClone(programme)
  value.effectiveOn = '2026-10-01'
  value.stages[0].blocks[0].anchor = '2026-10-01'
  value.stages[0].blocks[1].anchor = '2026-10-02'
  value.stages[0].blocks[2].anchor = '2026-10-03'
  recordCoachEvent(state, { kind: 'prescription', id: 'p', at: Date.parse('2026-10-01T00:00Z'), value: { exercises: {}, validUntil: now, programme: value } })
  assert.deepEqual(readCoachProfile(state, Date.parse('2026-10-03T16:00Z')).programme.occurrences.map(o => [o.blockId, o.status]), [['daily', 'held'], ['alternate', 'held']])
  assert.deepEqual(readCoachProfile(state, Date.parse('2026-10-04T13:00Z')).programme.occurrences.map(o => [o.blockId, o.status]), [['daily', 'held'], ['cycle', 'due']])
})

test('invalid programme instructions and unsafe legacy approval fields cannot be recorded', () => {
  const value = { exercises: {}, validUntil: now + 86400000, programme: structuredClone(programme) }
  value.programme.stages[0].blocks[0].dose = { exercises: [{ id: 'exercise', rows: 2, reps: -3, kg: 0 }] }
  assert.throws(() => recordCoachEvent({ routines }, { kind: 'prescription', id: 'bad', at: now, value }), /Invalid fitness coach record/)
  value.programme.stages[0].blocks[0].dose = null
  value.exercises.exercise = { maxKg: 100 }
  assert.throws(() => recordCoachEvent({ routines }, { kind: 'prescription', id: 'bad', at: now, value }), /Invalid fitness coach record/)
})

test('a changed linked routine holds previously confirmed dose and cannot be reconfirmed without review', () => {
  const state = { routines: structuredClone(routines) }
  const value = { exercises: {}, validUntil: now + 86400000, programme: structuredClone(programme) }
  value.programme.stages[0].blocks[0].dose = { exercises: [{ id: 'exercise', rows: 2, reps: 3, kg: 0 }] }
  recordCoachEvent(state, { kind: 'prescription', id: 'confirmed', at: now, value })
  assert.equal(readCoachProfile(state, now).programme.occurrences[0].status, 'due')
  state.routines[0].prog = 'double'
  assert.equal(readCoachProfile(state, now).programme.occurrences[0].reason, 'invalid-block-link')
  assert.throws(() => recordCoachEvent(state, { kind: 'prescription', id: 'revision', at: now, value }), /Invalid fitness coach record/)
})
