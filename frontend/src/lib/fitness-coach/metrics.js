import { measuredWork } from '../../../../api/coach/core/evidence.js'
import { isAssisted } from '../exercises.ts'
import { measurementMetric, validMeasurement } from './measurements.js'
import { completedVolumeOf, isSideSet, isWarmupRow } from '../workout-model.ts'
import { distanceKmOf } from '../distance.js'
import { LB_TO_KG } from '../recovery.ts'

const positive = value => Number.isFinite(value) && value > 0 ? value : 0
export const secondsOf = row => positive(row.sec) || positive(row.min) * 60
export const metresOf = row => positive(row.m) || positive(distanceKmOf(row)) * 1000

export const metricNames = ['sessions', 'sets', 'reps', 'volume', 'duration', 'distance',
  'bestDuration', 'bestDistance', 'bestLoad', 'bestSpeed', ...Object.keys(measurementMetric)]
const best = metric => metric.startsWith('best')

function rowCredit(row, metric, kg) {
  if (metric === 'volume') return completedVolumeOf(row) * kg
  if (metric === 'sets' || metric === 'sessions') {
    return measuredWork(row) ? 1 : 0
  }
  if (isSideSet(row)) {
    const values = [rowCredit(row.sides.L, metric, kg), rowCredit(row.sides.R, metric, kg)]
    return best(metric) ? Math.max(...values) : values[0] + values[1]
  }
  if (row.done !== true) return 0
  if (Object.hasOwn(measurementMetric, metric)) {
    const field = measurementMetric[metric]
    return validMeasurement(field, row[field]) ? row[field] : 0
  }
  switch (metric) {
    case 'duration': case 'bestDuration': return secondsOf(row)
    case 'distance': case 'bestDistance': return metresOf(row)
    case 'bestLoad': return measuredWork(row) ? positive(row.w) * kg : 0
    case 'bestSpeed': return secondsOf(row) > 0 ? positive(row.speed) : 0
    case 'reps': return positive(row.r) + (row.drops || []).reduce((total, drop) => total + positive(drop.r), 0)
    default: return 0
  }
}

export function combineCredit(metric, a, b) {
  return best(metric) ? Math.max(a, b) : a + b
}

export function workoutCredit(entries, goal, unit, exercises, planned = false) {
  const metric = goal.metric ?? 'sessions'
  const kg = unit === 'lb' ? LB_TO_KG : 1
  let credit = 0
  for (const entry of entries || []) {
    if (!goal.exerciseIds.includes(entry.id) || (goal.stimulus != null && goal.stimulus !== (entry.target?.coachStimulus ?? exercises[entry.id]?.stimulus))) continue
    const assisted = isAssisted(entry)
    if (assisted && ['volume', 'bestLoad'].includes(metric)) continue
    for (const row of entry.sets || []) {
      if (!row || isWarmupRow(row)) continue
      const actual = planned ? { ...row, done: true, ...(isSideSet(row) ? { sides: {
        L: { ...row.sides.L, done: true }, R: { ...row.sides.R, done: true },
      } } : {}) } : row
      const value = rowCredit(actual, metric, kg)
      if (value <= 0 || (goal.qualifyingDose != null
        && ((assisted && ['volume', 'bestLoad'].includes(goal.qualifyingMetric))
          || rowCredit(actual, goal.qualifyingMetric ?? metric, kg) < goal.qualifyingDose))) continue
      if (metric === 'sessions') return 1
      credit = combineCredit(metric, credit, value)
    }
  }
  return credit
}


// Preserve the presence of actual measurements separately from numeric goal credit.
export function measuredGoalActuals(entries, goal, exercises, result) {
  const field = measurementMetric[goal.metric]
  if (!field) return
  result.field = field
  for (const entry of entries || []) {
    if (!goal.exerciseIds.includes(entry.id) || (goal.stimulus != null
      && goal.stimulus !== (entry.target?.coachStimulus ?? exercises[entry.id]?.stimulus))) continue
    for (const row of entry.sets || []) {
      if (!row || isWarmupRow(row)) continue
      const actuals = isSideSet(row) ? [['L', row.sides.L], ['R', row.sides.R]] : [[row.side, row]]
      for (const [side, actual] of actuals) {
        if (actual?.done !== true || !validMeasurement(field, actual[field])) continue
        result.best = Math.max(result.best ?? 0, actual[field])
        if (side === 'L' || side === 'R') result[side] = Math.max(result[side] ?? 0, actual[field])
      }
    }
  }
}
