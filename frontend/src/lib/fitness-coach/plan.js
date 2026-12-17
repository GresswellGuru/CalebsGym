import { readCoachProfile } from './profile.js'
import { isAssisted, isDistanceEx } from '../exercises.ts'
import { buildSession } from '../session-builder.js'
import { buildPlannedEntry } from '../session-start.js'
import { hasCompletedWork, isWarmupRow } from '../workout-model.ts'
import { ownSetRest, restSecFor, transitionRestFor, warmupRestSecFor } from '../supersetFlow.js'
import { LB_TO_KG } from '../recovery.ts'

const DAY = 86400000
const empty = reason => ({ entries: [], minutes: 0, reason })

function sessionCoverage(workouts, goal, now, active) {
  const since = now - goal.windowDays * DAY
  const qualifies = e => goal.exerciseIds.includes(e.id)
    && e.sets?.some(row => row?.done === true && !isWarmupRow(row) && row.r > 0)
  const sessions = new Set(workouts.filter(w => w.id && w.start >= since && w.end >= w.start && w.end <= now
    && w.entries?.some(qualifies)).map(w => w.id))
  const credited = !!(active?.id && active.start >= since && active.start <= now && active.entries.some(qualifies))
  if (credited) sessions.add(active.id)
  return { coverage: sessions.size, credited }
}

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

function assessEntry(state, cfg, limits, day, remaining) {
  if (cfg.mode !== 'reps' || isAssisted(cfg.id) || isDistanceEx(cfg.id) || !limits || !['kg', 'lb'].includes(state.unit)) return null
  const { maxKg, maxReps, maxRows, minWorkRows = 1 } = limits
  if (!Number.isFinite(maxKg) || maxKg < 0
    || ![maxReps, maxRows, minWorkRows].every(x => Number.isInteger(x) && x >= 1)) return null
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
  let { sets } = built
  const completed = remaining?.completed ?? []
  const completedWork = completed.filter(row => !isWarmupRow(row))
  const workDone = completedWork.length
  const qualifyingWork = completedWork.filter(row => row.done === true && row.r > 0).length
  if (remaining) {
    // A previously logged ramp fulfills identical rungs from the rebuilt entry. Different
    // warmups still need their own time and share the same clinical row cap.
    const ramp = completed.filter(isWarmupRow)
    const fulfilled = new Set()
    let work = 0
    sets = sets.filter(row => {
      if (!isWarmupRow(row)) return ++work > workDone
      const index = ramp.findIndex((done, i) => !fulfilled.has(i) && row.r === done.r && row.w === done.w)
      if (index < 0) return true
      fulfilled.add(index)
      return false
    })
  }
  if (!sets.length || (!remaining && sets.length > maxRows)
    || sets.some(row => !withinRowBounds(row, limits, state.unit))) return null
  const workRest = remaining ? restSecFor([built], [0], state.restSec) : cfg.restSec
  const transition = remaining ? transitionRestFor([built], [0], state.nextRestSec) ?? workRest : 0
  const setup = Math.max(90, transition, remaining?.leadingRestSec ?? 0)
  const minutesFor = rows => (rows.reduce((total, row) => total + Math.max(35, row.r * 4), 0)
    + rows.slice(0, -1).reduce((total, row, index) => total + (ownSetRest(row)
      ?? warmupRestSecFor({ ...built, sets: rows }, index, workRest, state.warmupRestSec)), setup)) / 60
  let minutes = minutesFor(sets)
  if (remaining) {
    while (sets.length + completed.length > maxRows || minutes > remaining.budget) {
      if (!sets.length || isWarmupRow(sets.at(-1))) return null
      sets = sets.slice(0, -1)
      minutes = minutesFor(sets)
      noProg = true
    }
    // An adapted entry sharing actuals with an earlier prescription can't safely establish
    // a progression baseline for the rebuilt target.
    if (completed.length || remaining.previous?.noProg) noProg = true
  }
  if (sets.filter(row => !isWarmupRow(row)).length < Math.max(1, minWorkRows - qualifyingWork)) return null
  return { entry: { id: cfg.id, ...built, sets, ...(noProg || deload ? { noProg: true } : {}) }, minutes }
}

export function planWorkout(state, { now, day, minutes, goals, prescription, remaining }) {
  if (!Number.isFinite(now) || !Array.isArray(goals) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || !Number.isFinite(minutes) || minutes <= 0)
    return empty('invalid-request')
  if (!Number.isFinite(prescription?.validUntil) || now >= prescription.validUntil || !prescription.exercises)
    return empty('approval-unavailable')
  const priorities = new Map()
  const terms = new Set()
  const outstanding = []
  let deferredMinimums = 0
  for (const goal of goals) {
    if (!Array.isArray(goal?.exerciseIds) || !Array.isArray(goal.muscles)
      || ![goal.windowDays, goal.target, goal.priority].every(x => Number.isFinite(x) && x > 0))
      return empty('invalid-request')
    const minimum = goal.minimum ?? 0
    if (!Number.isFinite(minimum) || minimum < 0 || minimum > goal.target) return empty('invalid-request')
    const { coverage, credited } = sessionCoverage(state.workouts || [], goal, now, remaining && state.active)
    if (credited) {
      if (minimum > coverage) deferredMinimums++
      continue
    }
    const deficit = Math.max(0, goal.target - coverage)
    if (!(deficit > 0)) continue
    outstanding.push({ goal, minimum: minimum > coverage })
    for (const term of goal.muscles) terms.add(term)
    for (const id of new Set(goal.exerciseIds)) {
      if (!Object.hasOwn(prescription.exercises, id)) continue
      const score = priorities.get(id) || { minimum: 0, ideal: 0 }
      if (minimum > coverage) score.minimum += goal.priority * ((minimum - coverage) / minimum)
      score.ideal += goal.priority * (deficit / goal.target)
      priorities.set(id, score)
    }
  }
  if (remaining) for (const [id, minimum] of remaining.minimums) {
    if (!Object.hasOwn(prescription.exercises, id)) continue
    for (const goal of goals) {
      if (goal.exerciseIds.includes(id)) goal.muscles.forEach(term => terms.add(term))
    }
    priorities.set(id, { ...priorities.get(id), required: minimum })
  }
  if (!terms.size || !priorities.size) return { ...empty('no-approved-deficit'),
    ...(remaining ? { minimumShortfalls: deferredMinimums + outstanding.filter(x => x.minimum).length } : {}) }
  const previous = new Map(remaining ? state.active.entries.map(entry => [entry.id, entry]) : [])
  const comparePriority = (a, b) => Number(!!b.required) - Number(!!a.required)
    || (b.minimum || 0) - (a.minimum || 0) || (b.ideal || 0) - (a.ideal || 0)
  const ranked = [...priorities.entries()].sort(([, a], [, b]) => comparePriority(a, b))
  const ranks = new Map()
  let rank = ranked.length
  ranked.forEach(([id, score], index) => {
    const prev = ranked[index - 1]?.[1]
    if (prev && comparePriority(score, prev)) rank--
    ranks.set(id, rank)
  })
  const session = buildSession(state, {
    now, today: day, minutes, terms: [...terms], exclude: remaining?.exclude,
    selection: {
      priority: id => (ranks.get(id) || 0) * 2 + (ranks.has(id) && previous.has(id) ? 1 : 0),
      assess: (cfg, budget, picks) => {
        if (!remaining) return assessEntry(state, cfg, prescription.exercises[cfg.id], day)
        if (!priorities.get(cfg.id)?.required && !outstanding.some(({ goal }) => goal.exerciseIds.includes(cfg.id)
          && !picks.some(pick => goal.exerciseIds.includes(pick.id)))) return null
        const entry = previous.get(cfg.id)
        return assessEntry(state, cfg, prescription.exercises[cfg.id], day, {
          budget, leadingRestSec: picks.length ? 0 : remaining.leadingRestSec, previous: entry, completed: (entry?.sets || []).filter(hasCompletedWork),
        })
      },
    },
  })
  const minimumShortfalls = deferredMinimums + outstanding.filter(({ goal, minimum }) => minimum
    && !session.picks.some(pick => goal.exerciseIds.includes(pick.id))).length
  if (!session.picks.length) return { ...empty('no-safe-session'), ...(remaining ? { minimumShortfalls } : {}) }
  return {
    entries: session.picks.map(pick => pick.assessed.entry),
    minutes: session.minutes,
    reason: null,
    ...(remaining ? { minimumShortfalls } : {}),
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

export function currentLimits(state, now) {
  const profile = readCoachProfile(state, now)
  const { prescription, recovery } = profile
  const configured = Object.entries(prescription?.exercises || {})
  const exercises = Object.fromEntries(configured.flatMap(([id, limits]) => {
    const allowed = Number.isFinite(prescription.validUntil) && now < prescription.validUntil && applyResponse(limits, recovery)
    return allowed ? [[id, allowed]] : []
  }))
  return { ...profile, exercises }
}

export function planFromProfile(state, options) {
  const { goals, prescription, conflicts, recovery, exercises } = currentLimits(state, options.now)
  if (conflicts.includes('prescription')) return empty('prescription-conflict')
  if (conflicts.includes('goals')) return empty('goals-conflict')
  if (!prescription) return empty('approval-unavailable')
  if (!goals) return empty('goals-unavailable')
  const configured = Object.entries(prescription.exercises || {})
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
