import { eligibleEvidence, recordedWork } from '../../../../api/coach/core/evidence.js'
import { historicalReports } from '../../../../api/coach/core/fitness-profile.js'
import { validMovementQuality } from '../../../../api/coach/core/exercise-measurements.js'
import { isWarmupRow } from '../workout-model.ts'
import { isoLocal } from '../../../../api/coach/core/manual-activity.js'

export function linkedOpportunity(goal, entry, configured) {
  return goal.exerciseIds?.includes(entry.id)
    && (goal.stimulus == null || goal.stimulus === (entry.target?.coachStimulus ?? configured[entry.id]?.stimulus))
}

export function participated(goal, workout, configured) {
  return eligibleEvidence(workout) && (workout.entries || []).some(entry => linkedOpportunity(goal, entry, configured)
    && (entry.sets || []).some(row => recordedWork(row) || (!isWarmupRow(row) && [row, row.sides?.L, row.sides?.R].some(actual =>
      actual?.done === true && validMovementQuality(actual.movementQuality)))))
}

export function qualitativeProgress(state, goal, now, activities, configured) {
  const sports = goal.activity?.sports || []
  const participation = (state.workouts || []).filter(workout => workout.d <= isoLocal(now) && (!Number.isFinite(workout.end) || workout.end <= now)
    && participated(goal, workout, configured)).map(workout => {
    const observations = (workout.entries || []).filter(entry => linkedOpportunity(goal, entry, configured))
      .flatMap(entry => (entry.sets || []).filter(row => !isWarmupRow(row))
        .flatMap(row => row.sides ? [['L', row.sides.L], ['R', row.sides.R]] : [[row.side, row]])
        .filter(([, actual]) => actual?.done === true && validMovementQuality(actual.movementQuality))
        .map(([side, actual]) => ({ exerciseId: entry.id, ...(side ? { side } : {}), text: actual.movementQuality })))
    return { id: workout.id, date: workout.d, source: workout.reported ? 'reported-workout' : 'workout',
      ...(observations.length ? { observations } : {}) }
  })
  for (const { activity } of activities.completed) if (sports.includes(activity.sport)) {
    participation.push({ id: activity.id, date: activity.d, sport: activity.sport, source: activity.src || 'activity' })
  }
  for (const report of historicalReports(state)) if (report.kind === 'activity-range' && sports.includes(report.sport)) {
    participation.push({ id: report.id, from: report.from, to: report.to, sport: report.sport, ...(Number.isInteger(report.count) ? { count: report.count } : {}), source: 'reported-range' })
  }
  participation.sort((a, b) => (b.date ?? b.to ?? '').localeCompare(a.date ?? a.to ?? '') || String(a.id).localeCompare(String(b.id)))
  return { assessment: 'manual', participation: participation.slice(0, 20),
    ...(participation.length > 20 ? { participationTruncated: true } : {}) }
}
