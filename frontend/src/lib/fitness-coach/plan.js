import { stageDecisionEvent, programmeDay } from '../../../../api/coach/core/rehab-programme.js'
import { evidenceFingerprint, satisfactoryRecovery } from './transition-evidence.js'
import { modeProgression } from './mode-progression.js'
import { validQualitativeGoal } from '../../../../api/coach/core/qualitative-goals.js'
import { linkedOpportunity, participated, qualitativeProgress } from './qualitative.js'
import { calendarProgress } from './calendar-rehab.js'
import { eligibleEvidence } from '../../../../api/coach/core/evidence.js'
import { requiredEquipment } from '../equipment.js'
import { isoLocal, activityGroups, qualifiedActivityGroups } from '../../../../api/coach/core/manual-activity.js'
import { measurementFields, measurementMetric, measurementAllowsProgression } from './measurements.js'
import { stackOf } from '../dumbbells.ts'
import { readRehabRules, rehabProgress, prerequisiteDone, meetsDose, withinRowBounds } from './rehab.js'
import { musclesOf } from '../muscles.ts'
import { calendarValidityEnd, validityEnd, readCoachProfile } from './profile.js'
import { allExercises, isAssisted, isCardio, isDistanceEx, isOneLimb } from '../exercises.ts'
import { buildSession } from '../session-builder.js'
import { buildPlannedEntry } from '../session-start.js'
import { hasCompletedWork, isSideSet, isWarmupRow, syncSideAggregate } from '../workout-model.ts'
import { ownSetRest, restSecFor, transitionRestFor, warmupRestSecFor } from '../supersetFlow.js'
import { LB_TO_KG } from '../recovery.ts'
import { REP_HOLD_BACK, REP_HOLD_MAX, repHoldOf } from '../rep-hold.ts'
import { defaultConfig } from '../history.ts'
import { activityContext, activityCredit } from './activity.ts'
import { combineCredit, metresOf, metricNames, measuredGoalActuals, secondsOf, workoutCredit } from './metrics.js'

const DAY = 86400000
const empty = reason => ({ entries: [], minutes: 0, reason })

function goalCoverage(state, goal, now, active, configured) {
  const since = now - goal.windowDays * DAY
  const metric = goal.metric ?? 'sessions'
  const seen = new Set()
  let coverage = 0
  const measurements = {}
  for (const workout of [active, ...(state.workouts || [])]) {
    if (!eligibleEvidence(workout) || !workout?.id || seen.has(workout.id)) continue
    const datedReport = workout.reported === true && workout.start == null && workout.end == null
    const inWindow = datedReport ? workout.d >= isoLocal(since) && workout.d <= isoLocal(now)
      : workout.start >= since && workout.start <= now && (workout === active || (workout.end >= workout.start && workout.end <= now))
    if (!inWindow) continue
    seen.add(workout.id)
    coverage = combineCredit(metric, coverage, workoutCredit(workout.entries, goal, state.unit, configured))
    measuredGoalActuals(workout.entries, goal, configured, measurements)
  }
  return { coverage, measurements, credited: metric === 'sessions' && eligibleEvidence(active) && active?.start >= since && active.start <= now
    && workoutCredit(active.entries, goal, state.unit, configured) > 0 }
}

function validGoal(goal, target) {
  return Array.isArray(goal?.exerciseIds) && Array.isArray(goal.muscles)
    && metricNames.includes(goal.metric ?? 'sessions')
    && (goal.qualifyingMetric == null || metricNames.includes(goal.qualifyingMetric))
    && (goal.qualifyingDose == null || (Number.isFinite(goal.qualifyingDose) && goal.qualifyingDose > 0))
    && [goal.windowDays, target, goal.priority].every(value => Number.isFinite(value) && value > 0)
    && Number.isFinite(goal.minimum ?? 0) && (goal.minimum ?? 0) >= 0 && (goal.minimum ?? 0) <= target
}

function coverageOf(state, goal, now, active, configured, activity) {
  const { coverage, credited, measurements } = goalCoverage(state, goal, now, active, configured)
  return {
    coverage: combineCredit(goal.metric ?? 'sessions', coverage, activity),
    credited, measurements,
  }
}

export function goalProgress(state, goals, prescription, now) {
  const activities = activityContext(state, now)
  return (Array.isArray(goals) ? goals : []).map((goal, index) => {
    if (goal?.metric === 'qualitative') return validQualitativeGoal(goal)
      ? { ...goal, index, ...qualitativeProgress(state, goal, now, activities, prescription?.exercises ?? {}) } : { index, invalid: true }
    if (!validGoal(goal, goal?.ideal)) return { index, invalid: true }
    const { coverage, measurements } = coverageOf(state, goal, now, null, prescription?.exercises ?? {}, activityCredit(activities, goal, now))
    return {
      ...goal, index, coverage,
      ...(Object.hasOwn(measurementMetric, goal.metric) ? { measurements: { field: measurementMetric[goal.metric], ...measurements } } : {}),
      minimumRemaining: Math.max(0, (goal.minimum ?? 0) - coverage),
      idealRemaining: Math.max(0, (goal.ideal ?? 0) - coverage),
    }
  })
}

function coachConfig(ex, cfg, limits, state) {
  const mode = limits.mode ?? (isCardio(ex) ? 'cardio' : isDistanceEx(ex) ? 'distance' : cfg.mode)
  const base = mode === cfg.mode ? cfg : { ...defaultConfig(ex.id, mode, state), id: ex.id, mode }
  const side = limits.side ?? (['reps', 'time'].includes(mode) && isOneLimb(ex))
  return { ...base, side, ...(
    mode === 'reps' ? { reps: limits.reps ?? (side ? base.reps * 2 : base.reps), ...(limits.repHold == null ? {} : { repHold: limits.repHold }) }
      : mode === 'time' ? { sec: limits.sec ?? base.sec }
        : mode === 'distance' ? { m: limits.m ?? base.m }
          : { min: limits.min ?? base.min, speed: limits.speed ?? base.speed,
            incline: limits.incline, level: limits.level }
  ) }
}

function assessEntry(state, cfg, limits, day, remaining, dose, now) {
  if (!limits || (limits.measurement != null && !measurementFields.includes(limits.measurement))
    || !['kg', 'lb'].includes(state.unit)
    || !['reps', 'time', 'distance', 'cardio'].includes(cfg.mode)
    || (cfg.side && !['reps', 'time'].includes(cfg.mode))
    || (cfg.repHold != null && (!Number.isInteger(cfg.repHold) || cfg.repHold < 1 || cfg.repHold > REP_HOLD_MAX))) return null
  const { maxRows, minWorkRows = 1 } = limits
  if (![maxRows, minWorkRows].every(x => Number.isInteger(x) && x >= 1)) return null
  if (dose) {
    const split = cfg.mode === 'time' && cfg.side
    if (split && dose.minimum % 2) return null
    cfg = { ...cfg, sets: split ? dose.minimum / 2 : dose.minimum, ...dose.target }
  }
  if (limits.reduced) {
    if (cfg.mode === 'time' && limits.maxSeconds > 0) cfg = { ...cfg, sec: Math.min(cfg.sec, limits.maxSeconds) }
    if (cfg.mode === 'distance' && limits.maxMetres > 0) cfg = { ...cfg, m: Math.min(cfg.m, limits.maxMetres) }
    if (cfg.mode === 'cardio' && limits.maxSeconds > 0 && limits.maxSpeed > 0) cfg = { ...cfg, min: Math.min(cfg.min, limits.maxSeconds / 60), speed: Math.min(cfg.speed, limits.maxSpeed) }
  }
  const kg = state.unit === 'lb' ? LB_TO_KG : 1
  const assisted = isAssisted(cfg.id)
  if (assisted && (cfg.mode !== 'reps' || cfg.side || !Number.isFinite(limits.assistanceKg)
    || !Number.isFinite(limits.minAssistanceKg) || (!limits.reduced && limits.assistanceKg < limits.minAssistanceKg)
    || Math.max(limits.assistanceKg, limits.minAssistanceKg) > limits.maxKg || limits.reducedKg != null)) return null
  if (assisted) cfg = { ...cfg, assisted: true, weight: Math.max(limits.assistanceKg, limits.minAssistanceKg) / kg }
  const workouts = limits.measurement == null ? state.workouts : (state.workouts || []).map(workout => ({
    ...workout, entries: (workout.entries || []).map(entry => entry.id === cfg.id
      && (entry.sets || []).some(row => hasCompletedWork(row) && !measurementAllowsProgression(row, limits))
      ? { ...entry, noProg: true } : entry),
  }))
  const snapshot = { ...state, workouts, active: { d: day } }
  const blocked = limits.allowProgression !== true || limits.reduced === true || !!dose
    || (limits.measurement != null && limits.progressionMinimum == null)
  const modeRule = !blocked && ['distance', 'cardio'].includes(cfg.mode) ? modeProgression(state, cfg, limits, now) : null
  let noProg = blocked || (!modeRule && cfg.mode !== 'reps' && cfg.mode !== 'time')
  if (modeRule) cfg = modeRule.cfg
  let entry = buildPlannedEntry(snapshot, cfg, null, { noProg: noProg || !!modeRule })
  if (modeRule) entry = { ...entry, plan: { policy: 'linear', kind: modeRule.kind, reason: modeRule.reason } }
  if (limits.reducedKg != null) {
    const workingLoad = Math.max(0, ...entry.sets.filter(row => !isWarmupRow(row)).map(row => row.w || 0))
    noProg = true
    entry = buildPlannedEntry(snapshot, { ...cfg, weight: Math.min(workingLoad, limits.reducedKg / kg) }, null, { noProg })
  }
  if (assisted) {
    const stack = stackOf(state, cfg.id)
    const fitStack = built => stack.length ? { ...built, sets: built.sets.map(row => ({
      ...row, w: stack.find(weight => weight >= row.w - 1e-6) ?? row.w,
    })) } : built
    const valid = built => built.sets.every(row => (!stack.length || stack.includes(row.w))
      && withinRowBounds(row, limits, state.unit, built.target))
    entry = fitStack(entry)
    if (!valid(entry)) {
      noProg = true
      entry = fitStack(buildPlannedEntry(snapshot, cfg, null, { noProg }))
      if (!valid(entry)) return null
    }
  }
  const { deload, ...built } = entry
  let { sets } = built
  const completed = remaining?.completed ?? []
  const previousTarget = remaining?.previous?.target
  if (completed.length && previousTarget?.mode
    && (previousTarget.mode !== cfg.mode || !!previousTarget.side !== !!cfg.side)) return null
  if (completed.length && remaining.previous?.target?.coachStimulus != null
    && remaining.previous.target.coachStimulus !== limits.stimulus) return null
  const completedWork = completed.filter(row => !isWarmupRow(row))
  const qualifyingWork = completedWork.filter(row => row.done === true && withinRowBounds(row, limits, state.unit, built.target)).length
  if (remaining) {
    // A previously logged ramp fulfills identical rungs from the rebuilt entry. Different
    // warmups still need their own time and share the same clinical row cap.
    const ramp = completed.filter(isWarmupRow)
    const fulfilled = new Set()
    const work = [...completedWork]
    sets = sets.flatMap(row => {
      if (!isWarmupRow(row)) {
        const index = work.findIndex(done => done.side === row.side)
        if (index < 0) return [row]
        const [done] = work.splice(index, 1)
        if (!isSideSet(done) || done.done) return []
        if (!isSideSet(row)) return [row]
        const sides = {
          L: done.sides.L.done ? done.sides.L : row.sides.L,
          R: done.sides.R.done ? done.sides.R : row.sides.R,
        }
        return [{ ...syncSideAggregate({ ...row, sides }), sides, at: done.at }]
      }
      const index = ramp.findIndex((done, i) => !fulfilled.has(i) && row.r === done.r && row.w === done.w
        && row.side === done.side && secondsOf(row) === secondsOf(done) && metresOf(row) === metresOf(done))
      if (index < 0) return [row]
      fulfilled.add(index)
      return []
    })
  }
  if (!sets.length || (!remaining && sets.length > maxRows)
    || sets.some(row => !withinRowBounds(row, limits, state.unit, built.target, true))) return null
  const workRest = remaining || dose || cfg.mode !== 'reps' ? restSecFor([built], [0], state.restSec) : cfg.restSec
  const transition = remaining || dose ? transitionRestFor([built], [0], state.nextRestSec) ?? workRest : 0
  const setup = Math.max(90, transition, remaining?.leadingRestSec ?? 0)
  const minutesFor = rows => (rows.reduce((total, row) => total + (secondsOf(row) || Math.max(35, (row.r || 0) * Math.max(4, repHoldOf(cfg, row) + REP_HOLD_BACK), metresOf(row) * 3)), 0)
    + rows.slice(0, -1).reduce((total, row, index) => total + (ownSetRest(row)
      ?? warmupRestSecFor({ ...built, sets: rows }, index, workRest, state.warmupRestSec)), setup)) / 60
  let minutes = minutesFor(sets)
  if (remaining) {
    const loggedRows = completed.filter(row => !isSideSet(row) || row.done).length
    const balanced = rows => cfg.mode !== 'time' || !cfg.side || [...completedWork, ...rows.filter(row => !isWarmupRow(row))]
      .reduce((difference, row) => difference + (row.side === 'L' ? 1 : -1), 0) === 0
    while (sets.length + loggedRows > maxRows || minutes > remaining.budget || !balanced(sets)) {
      if (!sets.length || isWarmupRow(sets.at(-1))) return null
      sets = sets.slice(0, -1)
      minutes = minutesFor(sets)
      noProg = true
    }
    // An adapted entry sharing actuals with an earlier prescription can't safely establish
    // a progression baseline for the rebuilt target.
    if (completed.length || remaining.previous?.noProg) noProg = true
  }
  if (completedWork.some(row => isSideSet(row) && !row.done
    && !sets.some(next => isSideSet(next) && (next.sides.L === row.sides.L || next.sides.R === row.sides.R)))) return null
  const remainingWork = sets.filter(row => !isWarmupRow(row))
  if (dose && (remainingWork.length !== dose.minimum - dose.count
    || remainingWork.some(row => !meetsDose(row, dose)))) return null
  if (remainingWork.length < Math.max(1, minWorkRows - qualifyingWork)) return null
  const target = { ...built.target,
    ...(limits.stimulus != null ? { coachStimulus: limits.stimulus } : {}),
    ...(limits.measurement != null ? { measurement: limits.measurement } : {}),
    ...(modeRule && !noProg ? { coachProgression: modeRule.policy, coachProgressionBaseline: modeRule.baseline, coachProgressionMinRows: modeRule.minRows } : {}),
    ...(dose?.occurrence ? { calendarOccurrence: dose.occurrence } : {}),
  }
  return { entry: { id: cfg.id, ...built, target, sets, ...(noProg || deload ? { noProg: true } : {}) }, minutes }
}

export function planWorkout(state, { now, day, minutes, goals, prescription, remaining, prescribedExercises, unavailable = [], calendar }) {
  if (!Number.isFinite(now) || !Array.isArray(goals) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || !Number.isFinite(minutes) || minutes <= 0)
    return empty('invalid-request')
  if (!prescription?.exercises) return empty('approval-unavailable')
  const configured = prescribedExercises || prescription.exercises
  const rules = readRehabRules({ ...prescription, exercises: configured })
  if (!rules) return empty('invalid-rehab-prescription')
  if (!Array.isArray(unavailable) || unavailable.some(name => typeof name !== 'string' || !name.trim())) return empty('invalid-request')
  const missing = new Set(unavailable.map(name => name.trim().toLowerCase()))
  const unavailableIds = new Set(missing.size ? allExercises(state)
    .filter(ex => requiredEquipment(ex).some(name => missing.has(name.toLowerCase()))).map(ex => ex.id) : [])
  const exclude = [...(remaining?.exclude || []), ...unavailableIds]
  const active = remaining ? state.active : null
  const activities = activityContext(state, now)
  const activityCredits = goals.map(goal => goal ? activityCredit(activities, goal, now) : 0)
  const activityReport = {
    ...(activityCredits.some(Boolean) ? { activityCredits } : {}),
    ...(activities.holdProgression ? { recentActivity: 'hold-progression' } : {}),
  }
  const rehab = rehabProgress(state, rules, now, active)
  if (calendar) for (const [id, dose] of calendar.available) rehab.available.set(id, dose)
  const report = picks => ({ ...activityReport, ...(rehab.slots.length ? { rehab: rehab.slots.map(slot => {
    const planned = slot.due && picks.some(pick => pick.id === slot.id)
    return { ...slot, planned, status: planned && slot.status === 'deferred' ? 'due' : slot.status }
  }) } : {}) })
  const expiry = validityEnd(prescription.validUntil, prescription.openEnded)
  if (expiry === null || now >= expiry)
    return { ...empty('approval-unavailable'), ...report([]) }
  const priorities = new Map()
  const qualitativeIds = new Set()
  const terms = new Set()
  const outstanding = []
  let deferredMinimums = 0
  for (const [index, goal] of goals.entries()) {
    if (goal?.metric === 'qualitative') {
      if (!validQualitativeGoal(goal)) return empty('invalid-request')
      if (participated(goal, active, configured)) continue
      outstanding.push({ goal, qualitative: true })
      for (const term of goal.muscles || []) terms.add(term)
      for (const id of new Set(goal.exerciseIds || [])) {
        if (!Object.hasOwn(prescription.exercises, id) || rules.timing.has(id) || calendar?.linked.has(id)
          || !linkedOpportunity(goal, { id }, configured)) continue
        const score = priorities.get(id) || { minimum: 0, ideal: 0 }
        score.ideal += goal.priority ?? 1
        qualitativeIds.add(id)
        priorities.set(id, score)
      }
      continue
    }
    if (!validGoal(goal, goal?.target)) return empty('invalid-request')
    const minimum = goal.minimum ?? 0
    const { coverage, credited } = coverageOf(state, goal, now, active, configured, activityCredits[index])
    if (credited) {
      if (minimum > coverage) deferredMinimums++
      continue
    }
    const deficit = Math.max(0, goal.target - coverage)
    if (!(deficit > 0)) continue
    outstanding.push({ goal, coverage, minimum, deficit })
    for (const term of goal.muscles) terms.add(term)
    for (const id of new Set(goal.exerciseIds)) {
      if (!Object.hasOwn(prescription.exercises, id) || rules.timing.has(id) || calendar?.linked.has(id)
        || (goal.stimulus != null && configured[id]?.stimulus !== goal.stimulus)) continue
      const score = priorities.get(id) || { minimum: 0, ideal: 0 }
      if (minimum > coverage) score.minimum += goal.priority * ((minimum - coverage) / minimum)
      score.ideal += goal.priority * (deficit / goal.target)
      priorities.set(id, score)
    }
  }
  if (remaining) for (const [id, minimum] of remaining.minimums) {
    if (!Object.hasOwn(prescription.exercises, id) || rules.timing.has(id) || calendar?.linked.has(id)) continue
    for (const goal of goals) {
      if (goal.exerciseIds?.includes(id)) (goal.muscles || []).forEach(term => terms.add(term))
    }
    priorities.set(id, { ...priorities.get(id), required: minimum })
  }
  const explicit = new Set(), required = new Set()
  const finished = id => calendar?.linked.has(id) ? calendar.completedInActive.has(id) : prerequisiteDone(active, id, rules, configured, state.unit)
  const eligible = id => Object.hasOwn(prescription.exercises, id)
    && !exclude.includes(id) && (!rules.timing.has(id) || rehab.available.has(id))
  let equipmentBlocked = false
  function collectPrerequisites(id, needed) {
    if (!eligible(id)) {
      if (unavailableIds.has(id)) equipmentBlocked = true
      return false
    }
    for (const prerequisite of rules.dependencies.get(id) || []) {
      if (finished(prerequisite) || needed.has(prerequisite)) continue
      if (!collectPrerequisites(prerequisite, needed)) return false
      needed.add(prerequisite)
    }
    return true
  }
  function comparePriority(a, b) {
    return Number(!!b.rehab) - Number(!!a.rehab)
      || (a.rehab && b.rehab ? a.deadline - b.deadline : 0) || Number(!!b.required) - Number(!!a.required)
      || (b.minimum || 0) - (a.minimum || 0) || (b.ideal || 0) - (a.ideal || 0)
  }
  for (const [id, dose] of rehab.available) {
    priorities.set(id, { rehab: true, deadline: dose.end })
    explicit.add(id)
    required.add(id)
  }
  for (const [id, score] of [...priorities].sort(([, a], [, b]) => comparePriority(a, b))) {
    const needed = new Set()
    if (!collectPrerequisites(id, needed)) {
      priorities.delete(id)
      continue
    }
    for (const prerequisite of needed) {
      const existing = priorities.get(prerequisite)
      if (!existing || comparePriority(score, existing) < 0) priorities.set(prerequisite, score)
      explicit.add(prerequisite)
      required.add(prerequisite)
    }
    if (rules.dependencies.has(id)) explicit.add(id)
  }
  const library = new Map(allExercises(state).map(ex => [ex.id, ex]))
  const explicitlySelected = id => {
    const ex = library.get(id)
    return explicit.has(id) || qualitativeIds.has(id) || !!configured[id]?.stimulus || !!configured[id]?.mode
      || isCardio(ex) || isDistanceEx(ex) || !!ex?.hd || isOneLimb(ex)
  }
  for (const id of priorities.keys()) {
    const ex = library.get(id)
    if (!ex || !explicitlySelected(id)) continue
    for (const [muscle, weight] of Object.entries(musclesOf(ex))) if (weight >= 1) terms.add(muscle)
  }
  if (!priorities.size) return { ...empty(equipmentBlocked ? 'equipment-unavailable' : 'no-approved-deficit'), ...report([]),
    ...(remaining ? { minimumShortfalls: deferredMinimums + outstanding.filter(x => x.minimum > x.coverage).length } : {}) }
  const previous = new Map(remaining ? state.active.entries.map(entry => [entry.id, entry]) : [])
  const ranked = [...priorities.entries()].sort(([, a], [, b]) => comparePriority(a, b))
  const ranks = new Map()
  let rank = ranked.length
  ranked.forEach(([id, score], index) => {
    const prev = ranked[index - 1]?.[1]
    if (prev && comparePriority(score, prev)) rank--
    ranks.set(id, rank)
  })
  const projected = (items, goal) => workoutCredit(items.map(({ assessed: { entry } }) => ({
    ...entry, sets: entry.sets.map(row => isSideSet(row) ? { ...row, sides: {
      L: row.sides.L.done ? { r: 0, w: 0 } : row.sides.L,
      R: row.sides.R.done ? { r: 0, w: 0 } : row.sides.R,
    } } : row),
  })), goal, state.unit, configured, true)
  const unmet = ({ goal, deficit, qualitative }, picks) => qualitative
    ? !picks.some(({ assessed }) => linkedOpportunity(goal, assessed.entry, configured))
    : Object.hasOwn(measurementMetric, goal.metric)
    ? !picks.some(({ assessed }) => goal.exerciseIds.includes(assessed.entry.id)
      && assessed.entry.target?.measurement === measurementMetric[goal.metric])
    : goal.metric?.startsWith('best')
    ? projected(picks, goal) < goal.target
    : projected(picks, goal) < deficit
  const session = buildSession(state, {
    now, today: day, minutes, terms: [...terms], exclude,
    selection: {
      priority: id => (ranks.get(id) || 0) * 2 + (ranks.has(id) && previous.has(id) ? 1 : 0),
      prescribed: explicitlySelected,
      allowUntargeted: true,
      required: id => explicit.has(id),
      movement: (ex, movement) => JSON.stringify([movement, configured[ex.id]?.stimulus ?? null]),
      config: (ex, cfg) => coachConfig(ex, cfg, prescription.exercises[ex.id], state),
      ready: (id, picks) => (rules.dependencies.get(id) || [])
        .every(prerequisite => finished(prerequisite) || picks.some(pick => pick.id === prerequisite)),
      assess: (cfg, budget, picks) => {
        const dose = rehab.available.get(cfg.id)
        const needed = required.has(cfg.id) || priorities.get(cfg.id)?.required
        const goalsForPick = outstanding.filter(item => item.goal.exerciseIds?.includes(cfg.id) && unmet(item, picks))
        if (!needed && !goalsForPick.length) return null
        const entry = previous.get(cfg.id)
        const approved = prescription.exercises[cfg.id]
        const bounds = activities.holdProgression ? { ...approved, allowProgression: false } : approved
        const assessed = assessEntry(state, cfg, bounds, day, remaining && {
          budget, leadingRestSec: picks.length ? 0 : remaining.leadingRestSec, previous: entry,
          completed: (entry?.sets || []).filter(hasCompletedWork),
        }, dose, now)
        if (dose?.occurrence && assessed && assessed.entry.sets.some(row => !isWarmupRow(row) && Math.abs(row.w - dose.target.weight) > 1e-5)) return null
        if (dose && assessed && now + (minutes - budget + assessed.minutes) * 60000 >= Math.min(dose.end, expiry)) return null
        if (!needed && assessed && !goalsForPick.some(({ goal, coverage, qualitative }) => {
          if (qualitative) return linkedOpportunity(goal, assessed.entry, configured)
          if (Object.hasOwn(measurementMetric, goal.metric))
            return assessed.entry.target?.measurement === measurementMetric[goal.metric]
          const credit = projected([{ assessed }], goal)
          return credit > (goal.metric?.startsWith('best') ? Math.max(coverage, projected(picks, goal)) : 0)
        })) return null
        return assessed
      },
    },
  })
  const minimumShortfalls = deferredMinimums + outstanding.filter(({ goal, coverage, minimum, qualitative }) => !qualitative && minimum > combineCredit(goal.metric ?? 'sessions', coverage, projected(session.picks, goal))).length
  if (!session.picks.length) return { ...empty('no-safe-session'), ...report([]), ...(remaining ? { minimumShortfalls } : {}) }
  return {
    ...report(session.picks),
    entries: session.picks.map(pick => pick.assessed.entry),
    minutes: session.minutes,
    reason: null,
    ...(remaining || goals.some(goal => Object.hasOwn(measurementMetric, goal?.metric)) ? { minimumShortfalls } : {}),
    minimum: session.picks.some(pick => priorities.get(pick.id).minimum > 0),
  }
}

// A rule may match one field or both. A known mismatch clears the rule. When it
// could still match and the required data are unknown, leave the affected exercise out.
function applyResponse(limits, recovery, assisted) {
  const { response, ...bounds } = limits || {}
  if (response === undefined) return bounds
  if (!response || !['exclude', 'reduce'].includes(response.action)) return null
  const { minPain, swelling, action } = response
  const caps = (assisted ? ['minAssistanceKg'] : ['maxKg', 'maxSeconds', 'maxMetres', 'maxSpeed']).filter(key => Object.hasOwn(response, key))
  if ((minPain == null && swelling == null)
    || (minPain != null && (!Number.isInteger(minPain) || minPain < 0 || minPain > 10))
    || (swelling != null && !['less', 'same', 'more'].includes(swelling))
    || (action === 'reduce' && (!caps.length || caps.some(key => !Number.isFinite(response[key]) || response[key] < 0)))) return null
  const observed = ['fresh', 'unknown'].includes(recovery.status) ? recovery.observation : null
  const pain = observed?.pain
  const swellingNow = observed?.swelling
  const matches = [
    ...(minPain == null ? [] : [Number.isInteger(pain) && pain >= 0 && pain <= 10 ? pain >= minPain : null]),
    ...(swelling == null ? [] : [['less', 'same', 'more'].includes(swellingNow) ? swellingNow === swelling : null]),
  ]
  if (matches.includes(false)) return bounds
  if (matches.includes(null) || action === 'exclude') return null
  return { ...bounds, reduced: true, ...Object.fromEntries(caps.map(key =>
    [key === 'maxKg' ? 'reducedKg' : key, key === 'minAssistanceKg' ? Math.max(bounds[key], response[key]) : Math.min(bounds[key], response[key])])) }
}

/** @param {import('../../types/model.ts').Workout | null} [active] */
export function currentLimits(state, now, active = null) {
  const profile = readCoachProfile(state, now)
  let { recovery } = profile
  if (profile.prescription?.programme) {
    const events = (state.fitnessCoachEvents || []).filter(event => event.kind === 'prescription')
    const seen = new Set()
    let ancestor = events.find(event => event.id === profile.prescriptionRevisions[0])
    while (ancestor?.value?.programme && ancestor.parents?.length === 1 && !seen.has(ancestor.id)) {
      seen.add(ancestor.id)
      ancestor = events.find(event => event.id === ancestor.parents[0])
    }
    // A held calendar draft can have no freshness window of its own. Only a
    // legacy prescription supplies an inherited recovery limit.
    const priorAge = profile.prescription.priorMaxCheckInAgeMs
      ?? (ancestor?.value?.programme ? null : ancestor?.value?.maxCheckInAgeMs)
    if (recovery.status === 'fresh' && Number.isFinite(priorAge) && now - recovery.at >= priorAge) recovery = { ...recovery, status: 'stale' }
  }
  // After a reversal, keep observing any evidence that authorised the restored stage.
  const restored = profile.programme?.status === 'active'
    && profile.prescription?.transition?.toStage !== profile.programme.stage?.id
    && profile.prescription?.programme
    ? stageDecisionEvent(state, profile.prescription.programme, now)?.value
    : null
  const transition = (restored || profile.prescription)?.transition
  const baseline = (restored || profile.prescription)?.transitionEvidence
  if (transition && baseline && profile.programme?.stage && profile.programme.stage.id === transition.toStage) {
    const changes = (before, after) => (before || []).some(record => {
      const current = after[record.id]
      return !current || !eligibleEvidence(current) || record.digest !== evidenceFingerprint(current)
    })
    const workouts = Object.fromEntries((state.workouts || []).map(workout => [workout.id, workout]))
    const groups = activityGroups(state.activities)
    const requiredWorkouts = new Set((baseline.workouts || []).map(record => record.id))
    const requiredActivities = new Set((baseline.activities || []).map(record => record.id))
    const activityAliases = new Set(groups.filter(group => group.some(item => requiredActivities.has(item.id))).flat().map(item => item.id))
    const occurrenceIds = new Set(transition.occurrenceIds)
    const competingReport = (state.fitnessCoachEvents || []).some(event => event.kind === 'hqHistorical'
      && event.epoch === (Number(state.resetAt) || 0) && (
        event.value?.kind === 'calendar-attribution' && (event.value.record === 'activity' ? activityAliases.has(event.value.recordId) : requiredWorkouts.has(event.value.recordId)) && !occurrenceIds.has(event.value.occurrence?.id)
        || event.value?.kind === 'tolerance' && event.value.revisionId === transition.fromRevision && event.value.tolerated !== true
        || event.value?.kind === 'calendar-rehab' && occurrenceIds.has(event.value.occurrence?.id) && event.value.status !== 'complete'))
    const concerning = (state.fitnessCoachEvents || []).some(event => event.kind === 'checkIn' && event.epoch === (Number(state.resetAt) || 0) && (event.at >= transition.at || (transition.reviewStartsOn && programmeDay(profile.prescription.programme.timeZone, event.at) >= transition.reviewStartsOn))
      && !satisfactoryRecovery(event.value, profile.prescription))
    const qualifiedActivityIds = new Set(qualifiedActivityGroups(groups).flat().map(item => item.id))
    const unresolvedActivity = (baseline.activities || []).some(record => !qualifiedActivityIds.has(record.id))
    if (changes(baseline.workouts, workouts) || changes(baseline.activities, state.activities || {}) || unresolvedActivity || concerning || competingReport) {
      profile.programme = { ...profile.programme, status: 'held', reason: 'transition-evidence-review', occurrences: profile.programme.occurrences.map(item => ({ ...item, status: 'held', reason: 'transition-evidence-review' })) }
      profile.prescription = { ...profile.prescription, programme: { ...profile.prescription.programme, hold: true } }
    }
  }
  const calendar = profile.prescription?.programme ? calendarProgress(state, { ...profile, recovery }, now, active) : null
  const calendarEnd = calendar && calendarValidityEnd(profile.prescription)
  // Keep the projected prescription JSON-safe too. Infinity is only used for comparisons.
  const prescription = calendar ? { ...profile.prescription, exercises: calendar.configured, blocks: profile.prescription.priorBlocks || {},
    validUntil: Number.isFinite(calendarEnd) ? calendarEnd : null, openEnded: calendarEnd === Infinity } : profile.prescription
  const configured = Object.entries(prescription?.exercises || {}).filter(([id]) => !calendar || !calendar.linked.has(id) || calendar.available.has(id))
  const exercises = Object.fromEntries(configured.flatMap(([id, limits]) => {
    const expiry = validityEnd(prescription.validUntil, prescription.openEnded)
    const allowed = expiry !== null && now < expiry && applyResponse(limits, recovery, isAssisted(id))
    return allowed ? [[id, allowed]] : []
  }))
  if (calendar) {
    for (const id of calendar.available.keys()) if (!exercises[id]) calendar.available.delete(id)
    const occurrences = calendar.programme.occurrences.map(occurrence => occurrence.status === 'due' && occurrence.exercises
      && !occurrence.exercises.some(ex => calendar.available.has(ex.exerciseId))
      ? { ...occurrence, status: 'held', reason: 'clinical-restriction' } : occurrence)
    calendar.programme = { ...calendar.programme, occurrences }
  }
  return { ...profile, recovery, prescription, exercises, ...(calendar ? { calendar, programme: calendar.programme } : {}) }
}

export function planFromProfile(state, options) {
  const { goals, personalGoals, prescription, conflicts, recovery, exercises, prescriptionRevisions, calendar, programme } = currentLimits(state, options.now, options.remaining ? state.active : null)
  if (conflicts.includes('prescription')) return empty('prescription-conflict')
  if (conflicts.includes('goals') || conflicts.includes('personalGoals')) return empty('goals-conflict')
  if (!prescription) return empty('approval-unavailable')
  if (!goals && !personalGoals?.length && !calendar && !Object.values(prescription.exercises || {}).some(bounds => bounds?.rehab !== undefined))
    return empty('goals-unavailable')
  const configured = Object.entries(prescription.exercises || {})
  const proposal = planWorkout(state, {
    ...options, calendar, prescribedExercises: prescription.exercises, goals: [...(goals || []).map(goal => ({ ...goal, target: goal?.ideal })), ...(personalGoals || [])],
    prescription: { ...prescription, exercises },
  })
  const uncertainRecovery = recovery.status !== 'fresh'
    && configured.some(([id, bounds]) => bounds?.response && !exercises[id])
  if ((uncertainRecovery || (calendar && recovery.status !== 'fresh')) && ['no-safe-session', 'no-approved-deficit'].includes(proposal.reason))
    proposal.reason = 'recovery-needed'
  else if (recovery.status === 'fresh' && proposal.reason === 'no-approved-deficit'
    && configured.some(([id, bounds]) => bounds?.response && !exercises[id]))
    proposal.reason = 'symptoms-restricted'
  const plannedProgramme = programme && { ...programme, occurrences: programme.occurrences.map(occurrence => ({ ...occurrence,
    planned: proposal.entries.some(entry => entry.target?.calendarOccurrence?.id === occurrence.id),
    ...(occurrence.status === 'due' && !occurrence.block.sport && !proposal.entries.some(entry => entry.target?.calendarOccurrence?.id === occurrence.id) ? { status: 'deferred' } : {}),
  })) }
  return { ...proposal, ...(plannedProgramme ? { programme: plannedProgramme } : {}), prescriptionRevisions, reduced: proposal.entries.some(entry => exercises[entry.id]?.reduced === true) }
}
