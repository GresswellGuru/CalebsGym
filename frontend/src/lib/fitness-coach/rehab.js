import { LB_TO_KG } from '../recovery.ts'
import { isSideSet, isWarmupRow } from '../workout-model.ts'
import { repHoldOf } from '../rep-hold.ts'
import { metresOf, secondsOf } from './metrics.js'

const HOUR = 3600000
const setsOf = (workout, id) => (workout?.entries || []).filter(entry => entry.id === id)
  .flatMap(entry => (entry.sets || []).map(row => ({ ...row, repHold: repHoldOf(entry.target, row) })))
const isWork = row => row.done === true && !isWarmupRow(row)

const numberIn = (value, min, max) => Number.isFinite(value) && Number.isFinite(max) && value >= min && value <= max
const modeFor = (row, limits, target) => limits.mode ?? target?.mode
  ?? (row.min != null ? 'cardio' : row.sec != null ? 'time' : row.m != null ? 'distance' : 'reps')

// Caps apply to recorded external load and native row fields, including warmups.
/** @param {Record<string, unknown> | null} [target] */
export function withinRowBounds(row, limits, unit, target = null, openOnly = false) {
  if (!row || !limits || !['kg', 'lb'].includes(unit)
    || row.drops?.length || row.clusters?.length || row.max || row.failure
    || (row.type != null && !['straight', 'normal'].includes(row.type))) return false
  if (limits.mode && target?.mode && limits.mode !== target.mode) return false
  const mode = modeFor(row, limits, target)
  const capKg = Math.min(limits.maxKg, limits.reducedKg ?? limits.maxKg)
  if (!Number.isFinite(capKg) || capKg < 0) return false
  if (limits.side === false && (row.sides != null || row.side != null)) return false
  if (row.sides != null) {
    return mode === 'reps' && isSideSet(row) && !row.side
      && [row.sides.L, row.sides.R].every(side => (openOnly && side.done === true)
        || (!side.sides && withinRowBounds(side, { ...limits, side: false }, unit, { mode })))
      && (openOnly && (row.sides.L.done || row.sides.R.done)
        ? [row.sides.L, row.sides.R].every(side => side.done || side.r <= Math.floor(limits.maxReps / 2))
        : Number.isInteger(row.sides.L.r + row.sides.R.r) && row.sides.L.r + row.sides.R.r <= limits.maxReps)
  }
  if (!isWarmupRow(row) && (limits.side === true || target?.side === true)
    && (mode === 'reps' || (mode === 'time' && row.side == null))) return false
  if (row.side != null && (mode !== 'time' || !['L', 'R'].includes(row.side))) return false
  if (row.w != null && !numberIn(row.w * (unit === 'lb' ? LB_TO_KG : 1), 0, capKg)) return false
  if (row.w != null && !Number.isFinite(row.w)) return false
  if (mode === 'reps') return Number.isInteger(row.r) && Number.isInteger(limits.maxReps) && numberIn(row.r, 1, limits.maxReps)
  if (mode === 'time') return numberIn(row.sec, Number.MIN_VALUE, limits.maxSeconds)
  if (mode === 'distance') return numberIn(row.m, Number.MIN_VALUE, limits.maxMetres)
  if (mode !== 'cardio') return false
  return numberIn(row.min * 60, Number.MIN_VALUE, limits.maxSeconds) && Number.isFinite(row.min)
    && numberIn(row.speed, 0, limits.maxSpeed)
    && numberIn(row.incline ?? 0, limits.minIncline ?? 0, limits.maxIncline ?? 0)
    && numberIn(row.level ?? 0, 0, limits.maxLevel ?? 0)
    && (row.km == null || numberIn(row.km, 0, Number.MAX_VALUE))
    && (!(row.km > 0) || numberIn(row.km * 60 / row.min, 0, limits.maxSpeed))
    && (limits.maxMetres == null || numberIn(metresOf(row), 0, limits.maxMetres))
}

export function meetsDose(row, dose) {
  if (dose.reps != null) {
    if (isSideSet(row)) {
      const { L, R } = row.sides
      if (Math.min(L.r, R.r) < Math.floor(dose.reps / 2) || L.r + R.r < dose.reps) return false
    } else if (!(row.r >= dose.reps)) return false
  }
  return (dose.seconds == null || secondsOf(row) >= dose.seconds) && (dose.metres == null || metresOf(row) >= dose.metres)
}

const qualifies = (row, dose, limits, unit) => isWork(row) && meetsDose(row, dose || {})
  && (limits?.repHold == null || row.repHold === limits.repHold)
  && withinRowBounds(row, limits, unit)

function doseRows(rows, minimum, limits) {
  if (!(limits?.mode === 'time' && (limits.side === true || rows.some(row => row.side)))) return rows.length
  // In a split timed dose a repeated hold on one limb cannot replace the other.
  const perSide = Math.ceil(minimum / 2)
  return ['L', 'R'].reduce((count, side) =>
    count + Math.min(perSide, rows.filter(row => row.side === side).length), 0)
}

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
    const { startsAt, intervalHours, windowHours, recoveryHours = 0, reps, sec, m, min } = rehab || {}
    const { minWorkRows, maxRows, maxReps, maxSeconds, maxMetres, mode = 'reps' } = limits
    const target = mode === 'reps' ? { reps } : mode === 'time' ? { sec } : mode === 'distance' ? { m } : { min }
    const field = Object.keys(target)[0]
    const value = target[field]
    const cap = mode === 'reps' ? maxReps : mode === 'time' ? maxSeconds : mode === 'distance' ? maxMetres : maxSeconds / 60
    if (!Number.isSafeInteger(startsAt) || ![intervalHours, windowHours, recoveryHours]
      .every(hours => Number.isSafeInteger(hours * HOUR) && typeof hours === 'number')
      || windowHours <= 0 || intervalHours < windowHours || recoveryHours < 0
      || !Number.isInteger(minWorkRows) || minWorkRows < 1 || !(minWorkRows <= maxRows)
      || !['reps', 'time', 'distance', 'cardio'].includes(mode)
      || Object.entries({ reps, sec, m, min }).some(([key, v]) => key !== field && v !== undefined)
      || (value !== undefined && (!numberIn(value, Number.MIN_VALUE, cap) || (mode === 'reps' && !Number.isInteger(value))))) return null
    timing.set(id, { startsAt, interval: intervalHours * HOUR, window: windowHours * HOUR,
      recovery: recoveryHours * HOUR, reps, seconds: sec ?? (min == null ? undefined : min * 60), metres: m,
      target: value === undefined ? {} : target, minimum: minWorkRows, limits })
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
  const limits = exercises[id]
  const minimum = limits?.minWorkRows ?? 1
  return doseRows(rows.filter(row => qualifies(row, dose, limits, unit)), minimum, limits) >= minimum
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
      const count = item => doseRows(item.rows.filter(row => qualifies(row, dose, dose.limits, state.unit)
        && (!Number.isFinite(row.at) || (row.at >= opensAt && row.at < closesAt && row.at <= now))),
      dose.minimum, dose.limits)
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
