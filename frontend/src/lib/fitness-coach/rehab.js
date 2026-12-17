import { LB_TO_KG } from '../recovery.ts'
import { isWarmupRow } from '../workout-model.ts'

const HOUR = 3600000
const setsOf = (workout, id) => (workout?.entries || []).filter(entry => entry.id === id).flatMap(entry => entry.sets || [])
const isWork = row => row.done === true && !isWarmupRow(row)
// This slice supports straight reps rows. Bounds apply to all rows, including warmups.
// The cap is on recorded external load, using the profile unit and the exercise's load convention.
export function withinRowBounds(row, limits, unit) {
  if (!row || !limits || !['kg', 'lb'].includes(unit)) return false
  const capKg = Math.min(limits.maxKg, limits.reducedKg ?? limits.maxKg)
  return Number.isFinite(capKg) && !row.side && !row.sides && !row.drops?.length && !row.clusters?.length
    && !row.max && !row.failure && Number.isInteger(limits.maxReps) && Number.isInteger(row.r) && row.r >= 1 && row.r <= limits.maxReps
    && (row.w == null || (Number.isFinite(row.w) && row.w >= 0
      && row.w * (unit === 'lb' ? LB_TO_KG : 1) <= capKg))
}

const qualifies = (row, reps, limits, unit) => isWork(row) && row.r >= reps && withinRowBounds(row, limits, unit)

function workStarted(rows, start, latest) {
  // Prefer the first recorded work set. Older workouts use the session start.
  return Math.min(...rows.map(row => Number.isFinite(row.at) && row.at >= start && row.at <= latest ? row.at : start))
}

// A block reference expands to all of its members. All prerequisites are local
// to the same workout. Reject dangling references and cycles before planning.
export function readRehabRules(prescription) {
  const exercises = prescription.exercises || {}
  const blocks = prescription.blocks === undefined ? {} : prescription.blocks
  if (!blocks || typeof blocks !== 'object' || Array.isArray(blocks)) return null
  const known = id => typeof id === 'string' && Object.hasOwn(exercises, id)
  const knownBlock = id => typeof id === 'string' && Object.hasOwn(blocks, id)
  const blockList = Object.values(blocks)
  for (const block of blockList) {
    if (!Array.isArray(block?.exercises) || !block.exercises.length || !block.exercises.every(known)
      || (block.after !== undefined && (!Array.isArray(block.after) || !block.after.every(knownBlock)))) return null
  }
  const members = names => names.flatMap(name => blocks[name].exercises)
  const timing = new Map()
  /** @type {Map<string, string[]>} */
  const dependencies = new Map()
  for (const block of blockList) {
    const prerequisites = members(block.after || [])
    for (const id of block.exercises) {
      if (prerequisites.length) dependencies.set(id, [...(dependencies.get(id) || []), ...prerequisites])
    }
  }
  for (const [id, limits] of Object.entries(exercises)) {
    const { rehab, after = [], afterBlocks = [] } = limits || {}
    if (!Array.isArray(after) || !after.every(known) || !Array.isArray(afterBlocks) || !afterBlocks.every(knownBlock)) return null
    const prerequisites = [...new Set([...(dependencies.get(id) || []), ...after, ...members(afterBlocks)])]
    if (prerequisites.length) dependencies.set(id, prerequisites)
    if (rehab === undefined) continue
    const { startsAt, intervalHours, windowHours, recoveryHours = 0, reps = 1 } = rehab || {}
    const { minWorkRows, maxRows, maxReps } = limits
    if (!Number.isSafeInteger(startsAt) || ![intervalHours, windowHours, recoveryHours]
      .every(hours => Number.isSafeInteger(hours * HOUR) && typeof hours === 'number')
      || windowHours <= 0 || intervalHours < windowHours || recoveryHours < 0
      || !Number.isInteger(minWorkRows) || minWorkRows < 1 || !(minWorkRows <= maxRows)
      || !Number.isInteger(reps) || reps < 1 || !(reps <= maxReps)) return null
    timing.set(id, { startsAt, interval: intervalHours * HOUR, window: windowHours * HOUR,
      recovery: recoveryHours * HOUR, reps, targetReps: rehab.reps, minimum: minWorkRows, limits })
  }
  const visited = new Set(), pending = new Set()
  function acyclic(id) {
    if (pending.has(id)) return false
    if (visited.has(id)) return true
    pending.add(id)
    if (!(dependencies.get(id) || []).every(acyclic)) return false
    pending.delete(id)
    visited.add(id)
    return true
  }
  return [...dependencies.keys()].every(acyclic) ? { timing, dependencies } : null
}

export function prerequisiteDone(active, id, rules, exercises, unit) {
  const rows = setsOf(active, id)
  const dose = rules.timing.get(id)
  return rows.filter(row => qualifies(row, dose?.reps ?? 1, exercises[id], unit)).length >= (exercises[id]?.minWorkRows ?? 1)
    && !rows.some(row => !isWarmupRow(row) && row.done !== true)
    && (rules.dependencies.get(id) || []).every(prerequisite => prerequisiteDone(active, prerequisite, rules, exercises, unit))
}

/** @param {import('../../types/model.ts').Workout | null} [active] */
export function rehabProgress(state, rules, now, active = null) {
  const slots = [], available = new Map()
  for (const [id, dose] of rules.timing) {
    if (now < dose.startsAt) continue
    const start = dose.startsAt + Math.floor((now - dose.startsAt) / dose.interval) * dose.interval
    const end = start + dose.window
    const actuals = []
    let latest = -Infinity
    for (const workout of state.workouts || []) {
      if (workout.id === active?.id || !Number.isFinite(workout.end) || workout.end > now) continue
      const rows = setsOf(workout, id).filter(isWork)
      if (!rows.length) continue
      latest = Math.max(latest, workout.end)
      const start = Number.isFinite(workout.start) ? workout.start : workout.end
      actuals.push({ rows, at: workStarted(rows, start, workout.end) })
    }
    // The first actual set assigns the exercise to a single window in this
    // workout. Later sets cannot start a second dose in the same workout.
    const activeRows = setsOf(active, id).filter(isWork)
    if (activeRows.length) actuals.push({ rows: activeRows, at: workStarted(activeRows, active.start ?? now, now), active: true })
    function progress(opensAt, closesAt) {
      const attempts = actuals.filter(item => item.at >= opensAt && item.at < closesAt)
      const count = item => item.rows.filter(row => qualifies(row, dose.reps, dose.limits, state.unit)
        && (!Number.isFinite(row.at) || (row.at >= opensAt && row.at < closesAt && row.at <= now))).length
      // A minimum is a dose within one workout. Repeated partial sessions never add up.
      const completedRows = Math.max(0, ...attempts.map(count))
      return { attempts, count, completedRows, slot: {
        id, opensAt, closesAt, completedRows, minimum: dose.minimum,
        status: completedRows >= dose.minimum ? 'completed' : attempts.length ? 'partial'
          : now >= closesAt ? 'missed' : 'deferred',
        due: now < closesAt, planned: false,
      } }
    }
    if (start > dose.startsAt && now < end) slots.push(progress(start - dose.interval, start - dose.interval + dose.window).slot)
    const current = progress(start, end)
    slots.push(current.slot)
    const activeAttempt = current.attempts.find(item => item.active)
    const activeCount = activeAttempt ? current.count(activeAttempt) : 0
    if (now >= end || current.completedRows >= dose.minimum || now - latest < dose.recovery
      || current.attempts.some(item => !item.active) || (activeRows.length > 0 && !activeAttempt)) continue
    available.set(id, { ...dose, end, count: activeCount })
  }
  return { slots, available }
}
