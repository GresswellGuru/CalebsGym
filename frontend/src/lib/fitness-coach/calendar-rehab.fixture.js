import { recordCoachEvent } from './profile.js'

export function calendarFixture(now = Date.parse('2026-11-06T12:00:00Z')) {
  const day = new Date(now).toISOString().slice(0, 10)
  const block = { id: 'daily', label: 'Daily', routineId: 'r', cadence: 'daily', anchor: day,
    dose: { exercises: [{ id: '0025', rows: 2, reps: 5, kg: 10 }] } }
  const state = { unit: 'kg', workouts: [], routines: [{ id: 'r', name: 'Synthetic', prog: 'off', ex: [{ id: '0025', sets: 2, reps: 5, weight: 10, warmup: 'none' }] }],
    restSec: 60, warmupAuto: false }
  recordCoachEvent(state, { id: 'program', kind: 'prescription', at: now - 1000, value: {
    validUntil: now + 3 * 86400000, maxCheckInAgeMs: 3600000, exercises: {}, priorValidUntil: now + 3 * 86400000,
    priorLimits: { '0025': { maxKg: 15, maxRows: 4, maxReps: 8, allowProgression: false } },
    programme: { timeZone: 'UTC', effectiveOn: day, activeStage: 'one', activationId: 'activation', source: 'Synthetic', hold: false,
      stages: [{ id: 'one', label: 'Stage one', blocks: [block, { id: 'cycle', label: 'Cycling', sport: 'cycling', cadence: 'alternate', anchor: day, dose: { minutes: 10 } }] }] },
  } })
  recordCoachEvent(state, { id: 'check', kind: 'checkIn', at: now - 100, value: { pain: 0, swelling: 'same' } })
  return state
}
