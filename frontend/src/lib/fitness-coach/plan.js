import { readCoachProfile } from './profile.js'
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
  const kg = state.unit === 'lb' ? LB_TO_KG : 1
  const snapshot = { ...state, active: { d: day } }
  let noProg = limits.allowProgression !== true
  let entry = buildPlannedEntry(snapshot, cfg, null, { noProg })
  if (limits.reducedKg != null) {
    const workingLoad = Math.max(0, ...entry.sets.filter(row => !isWarmupRow(row)).map(row => row.w || 0))
    noProg = true
    entry = buildPlannedEntry(snapshot, { ...cfg, weight: Math.min(workingLoad, limits.reducedKg / kg) }, null, { noProg })
  }
  const { deload, ...built } = entry
  const { sets } = built
  const capKg = Math.min(maxKg, limits.reducedKg ?? maxKg)
  if (!sets.length || sets.length > maxRows || sets.some(row => !row
    || row.sides || row.drops?.length || row.clusters?.length || row.max || row.failure
    || !Number.isInteger(row.r) || row.r < 1 || row.r > maxReps
    || (row.w != null && (!Number.isFinite(row.w) || row.w < 0 || row.w * kg > capKg)))) return null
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
    const minimum = goal.minimum ?? 0
    if (!Number.isFinite(minimum) || minimum < 0 || minimum > goal.target) return empty('invalid-request')
    const coverage = coveredSessions(state.workouts || [], goal, now)
    const deficit = Math.max(0, goal.target - coverage)
    if (!(deficit > 0)) continue
    for (const term of goal.muscles) terms.add(term)
    for (const id of new Set(goal.exerciseIds)) {
      if (!Object.hasOwn(prescription.exercises, id)) continue
      const score = priorities.get(id) || { minimum: 0, ideal: 0 }
      if (minimum > coverage) score.minimum += goal.priority * ((minimum - coverage) / minimum)
      score.ideal += goal.priority * (deficit / goal.target)
      priorities.set(id, score)
    }
  }
  if (!terms.size || !priorities.size) return empty('no-approved-deficit')
  const ranked = [...priorities.entries()].sort(([, a], [, b]) => b.minimum - a.minimum || b.ideal - a.ideal)
  const ranks = new Map()
  let rank = ranked.length
  ranked.forEach(([id, score], index) => {
    const prev = ranked[index - 1]?.[1]
    if (prev && (score.minimum !== prev.minimum || score.ideal !== prev.ideal)) rank--
    ranks.set(id, rank)
  })
  const session = buildSession(state, {
    now, today: day, minutes, terms: [...terms],
    selection: {
      priority: id => ranks.get(id),
      assess: cfg => assessEntry(state, cfg, prescription.exercises[cfg.id], day),
    },
  })
  if (!session.picks.length) return empty('no-safe-session')
  return {
    entries: session.picks.map(pick => pick.assessed.entry),
    minutes: session.minutes,
    reason: null,
    minimum: session.picks.some(pick => priorities.get(pick.id).minimum > 0),
  }
}

// A rule may match one field or both. A known mismatch clears the rule. When it
// could still match and the required data are unknown, leave the affected exercise out.
function applyResponse(limits, recovery) {
  const { response, ...bounds } = limits || {}
  if (response === undefined) return bounds
  if (!response || !['exclude', 'reduce'].includes(response.action)) return null
  const { minPain, swelling, action, maxKg } = response
  if ((minPain == null && swelling == null)
    || (minPain != null && (!Number.isInteger(minPain) || minPain < 0 || minPain > 10))
    || (swelling != null && !['less', 'same', 'more'].includes(swelling))
    || (action === 'reduce' && (!Number.isFinite(maxKg) || maxKg < 0))) return null
  const observed = ['fresh', 'unknown'].includes(recovery.status) ? recovery.observation : null
  const pain = observed?.pain
  const swellingNow = observed?.swelling
  const matches = [
    ...(minPain == null ? [] : [Number.isInteger(pain) && pain >= 0 && pain <= 10 ? pain >= minPain : null]),
    ...(swelling == null ? [] : [['less', 'same', 'more'].includes(swellingNow) ? swellingNow === swelling : null]),
  ]
  if (matches.includes(false)) return bounds
  if (matches.includes(null) || action === 'exclude') return null
  return { ...bounds, reducedKg: Math.min(bounds.maxKg, maxKg) }
}

export function planFromProfile(state, options) {
  const { goals, prescription, conflicts, recovery } = readCoachProfile(state, options.now)
  if (conflicts.includes('prescription')) return empty('prescription-conflict')
  if (conflicts.includes('goals')) return empty('goals-conflict')
  if (!prescription) return empty('approval-unavailable')
  if (!goals) return empty('goals-unavailable')
  const configured = Object.entries(prescription.exercises || {})
  const exercises = Object.fromEntries(configured.flatMap(([id, limits]) => {
    const allowed = applyResponse(limits, recovery)
    return allowed ? [[id, allowed]] : []
  }))
  const proposal = planWorkout(state, {
    ...options, goals: goals.map(goal => ({ ...goal, target: goal?.ideal })),
    prescription: { ...prescription, exercises },
  })
  const uncertainRecovery = recovery.status !== 'fresh'
    && configured.some(([id, bounds]) => bounds?.response && !exercises[id])
  if (uncertainRecovery && ['no-safe-session', 'no-approved-deficit'].includes(proposal.reason))
    return { ...proposal, reason: 'recovery-needed' }
  if (recovery.status === 'fresh' && proposal.reason === 'no-approved-deficit'
    && configured.some(([id, bounds]) => bounds?.response && !exercises[id]))
    return { ...proposal, reason: 'symptoms-restricted' }
  return { ...proposal, reduced: proposal.entries.some(entry => exercises[entry.id]?.reducedKg != null) }
}
