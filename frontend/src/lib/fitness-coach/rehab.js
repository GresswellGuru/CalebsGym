import { eligibleEvidence, measuredWork } from '../../../../api/coach/core/evidence.js'
import { coachRevisionAt, historicalReports } from '../../../../api/coach/core/fitness-profile.js'
import { isAssisted } from '../exercises.ts'
import { LB_TO_KG } from '../recovery.ts'
import { isSideSet, isWarmupRow } from '../workout-model.ts'
import { repHoldOf } from '../rep-hold.ts'
import { metresOf, secondsOf } from './metrics.js'

const setsOf = (workout, id) => (workout?.entries || []).filter(entry => entry.id === id)
  .flatMap(entry => (entry.sets || []).map(row => ({ ...row, repHold: repHoldOf(entry.target, row), target: { ...entry.target, id } })))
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
        || (!side.sides && withinRowBounds(side, { ...limits, side: false }, unit, { mode, id: target?.id, assisted: target?.assisted })))
      && (openOnly && (row.sides.L.done || row.sides.R.done)
        ? [row.sides.L, row.sides.R].every(side => side.done || side.r <= Math.floor(limits.maxReps / 2))
        : Number.isInteger(row.sides.L.r + row.sides.R.r) && row.sides.L.r + row.sides.R.r <= limits.maxReps)
  }
  if (!isWarmupRow(row) && (limits.side === true || target?.side === true)
    && (mode === 'reps' || (mode === 'time' && row.side == null))) return false
  if (row.side != null && (mode !== 'time' || !['L', 'R'].includes(row.side))) return false
  const assisted = isAssisted(target) || limits.minAssistanceKg != null
  const floor = assisted ? limits.minAssistanceKg : 0
  if (!Number.isFinite(floor) || floor < 0 || (assisted && !Number.isFinite(row.w))) return false
  if (row.w != null && !numberIn(row.w * (unit === 'lb' ? LB_TO_KG : 1), Math.max(0, floor - (assisted ? 1e-6 : 0)), capKg + (assisted ? 1e-6 : 0))) return false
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

const qualifies = (row, dose, limits, unit) => measuredWork(row) && meetsDose(row, dose || {})
  && (limits?.repHold == null || row.repHold === limits.repHold)
  && withinRowBounds(row, limits, unit, row.target)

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

export { readRehabRules } from '../../../../api/coach/core/rehab-rules.js'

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
  const revision = rules.timing.size ? coachRevisionAt(state, 'prescription', now)?.id : null
  const reports = revision == null ? [] : historicalReports(state)
    .filter(record => record.kind === 'rehab' && record.prescriptionId === revision)
  for (const [id, dose] of rules.timing) {
    if (now < dose.startsAt) continue
    const start = dose.startsAt + Math.floor((now - dose.startsAt) / dose.interval) * dose.interval
    const end = start + dose.window
    const actuals = []
    let latest = -Infinity
    for (const workout of state.workouts || []) {
      if (!eligibleEvidence(workout) || workout.id === active?.id || !Number.isFinite(workout.end) || workout.end > now) continue
      const rows = setsOf(workout, id).filter(isWork)
      if (!rows.length) continue
      if (rows.some(measuredWork)) latest = Math.max(latest, workout.end)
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
      const reported = [...new Set(reports.filter(record => record.exerciseId === id
        && record.opensAt === opensAt && record.closesAt === closesAt).map(record => record.status))]
      const reportedStatus = reported.length > 1 ? 'conflict' : reported[0]
      return { attempts, count, completedRows, reportedStatus, slot: {
        id, opensAt, closesAt, completedRows, minimum: dose.minimum,
        status: completedRows >= dose.minimum ? 'completed' : attempts.length ? 'partial'
          : now >= closesAt ? 'missed' : 'deferred',
        due: now < closesAt, planned: false, ...(reportedStatus ? { reportedStatus } : {}),
      } }
    }
    if (start > dose.startsAt && now < end) slots.push(progress(start - dose.interval, start - dose.interval + dose.window).slot)
    const current = progress(start, end)
    slots.push(current.slot)
    const activeAttempt = current.attempts.find(item => item.active)
    const activeCount = activeAttempt ? current.count(activeAttempt) : 0
    if (now >= end || current.reportedStatus || current.completedRows >= dose.minimum || now - latest < dose.recovery
      || current.attempts.some(item => !item.active) || (activeRows.length > 0 && !activeAttempt)) continue
    available.set(id, { ...dose, end, count: activeCount })
  }
  return { slots, available }
}
