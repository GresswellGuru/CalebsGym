import { isAssisted, isDistanceEx } from '../exercises.ts'
import { buildSession } from '../session-builder.js'
import { buildPlannedEntry } from '../session-start.js'
import { isWarmupRow } from '../workout-model.ts'
import { warmupRestSecFor } from '../supersetFlow.js'
import { LB_TO_KG } from '../recovery.ts'

const DAY = 86400000
const empty = reason => ({ entries: [], minutes: 0, reason })

function coveredSessions(workouts, goal, now) {
  const since = now - goal.windowDays * DAY
  return new Set(workouts.filter(w => w.id && w.start >= since && w.end >= w.start && w.end <= now
    && w.entries?.some(e => goal.exerciseIds.includes(e.id)
      && e.sets?.some(row => row?.done === true && !isWarmupRow(row) && row.r > 0))).map(w => w.id)).size
}

// This slice supports straight reps rows. Bounds apply to all rows, including warmups.
// The cap is on recorded external load, using the profile unit and the exercise's load convention.
function assessEntry(state, cfg, limits, day) {
  if (cfg.mode !== 'reps' || isAssisted(cfg.id) || isDistanceEx(cfg.id) || !limits || !['kg', 'lb'].includes(state.unit)) return null
  const { maxKg, maxReps, maxRows } = limits
  if (![maxKg, maxReps, maxRows].every(x => Number.isFinite(x) && x >= 0)) return null
  const noProg = limits.allowProgression !== true
  const { deload, ...built } = buildPlannedEntry({ ...state, active: { d: day } }, cfg, null, { noProg })
  const { sets } = built
  const kg = state.unit === 'lb' ? LB_TO_KG : 1
  if (!sets.length || sets.length > maxRows || sets.some(row => !row
    || row.sides || row.drops?.length || row.clusters?.length || row.max || row.failure
    || !Number.isInteger(row.r) || row.r < 1 || row.r > maxReps
    || (row.w != null && (!Number.isFinite(row.w) || row.w < 0 || row.w * kg > maxKg)))) return null
  const seconds = sets.reduce((total, row) => total + Math.max(35, row.r * 4), 0)
    + sets.slice(0, -1).reduce((total, _, index) => total + warmupRestSecFor(built, index, cfg.restSec, state.warmupRestSec), 90)
  return { entry: { id: cfg.id, ...built, ...(noProg || deload ? { noProg: true } : {}) }, minutes: seconds / 60 }
}

export function planWorkout(state, { now, day, minutes, goals, prescription }) {
  if (!Number.isFinite(now) || !Array.isArray(goals) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || !Number.isFinite(minutes) || minutes <= 0)
    return empty('invalid-request')
  if (!Number.isFinite(prescription?.validUntil) || now >= prescription.validUntil || !prescription.exercises)
    return empty('approval-unavailable')
  const priorities = new Map()
  const terms = new Set()
  for (const goal of goals) {
    if (!Array.isArray(goal?.exerciseIds) || !Array.isArray(goal.muscles)
      || ![goal.windowDays, goal.target, goal.priority].every(x => Number.isFinite(x) && x > 0))
      return empty('invalid-request')
    const deficit = Math.max(0, goal.target - coveredSessions(state.workouts || [], goal, now))
    if (!(deficit > 0 && goal.priority > 0)) continue
    for (const term of goal.muscles) terms.add(term)
    for (const id of goal.exerciseIds) {
      if (!Object.hasOwn(prescription.exercises, id)) continue
      priorities.set(id, (priorities.get(id) || 0) + goal.priority * (deficit / goal.target))
    }
  }
  if (!terms.size || !priorities.size) return empty('no-approved-deficit')
  const session = buildSession(state, {
    now, today: day, minutes, terms: [...terms],
    selection: {
      priority: id => priorities.get(id),
      assess: cfg => assessEntry(state, cfg, prescription.exercises[cfg.id], day),
    },
  })
  if (!session.picks.length) return empty('no-safe-session')
  return { entries: session.picks.map(pick => pick.assessed.entry), minutes: session.minutes, reason: null }
}
