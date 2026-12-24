import { measurementAllowsProgression } from './measurements.js'
import type { Entry, SetRow, State, Workout } from '../../types/model.ts'
import { allExercises, exOr } from '../exercises.ts'
import { exAvailable, requiredEquipment } from '../equipment.js'
import { hasCompletedWork, isSideSet, isWarmupRow } from '../workout-model.ts'
import { sameOccurrence } from './calendar-rehab.js'
import { currentLimits, planFromProfile } from './plan.js'
import { meetsDose, prerequisiteDone, readRehabRules, rehabProgress, withinRowBounds } from './rehab.js'
import { readCoachProfile, recordCoachEvent } from './profile.js'

type Swelling = 'unknown' | 'less' | 'same' | 'more'
type CoachCheckIn = { pain: number | null; swelling: Swelling }
type CoachSession = {
  minutes: number
  at?: number
  skipped?: string[]
  unavailable?: string[]
  plannedIds?: string[]
  pausedPartialIds?: string[]
}
type Active = Workout & { coach?: CoachSession }
type AdaptRequest = {
  minutes: number
  skip?: string
  unavailable?: string[]
  checkIn?: { id: string; at: number; value: CoachCheckIn } | null
  leadingRestSec?: number
}
type SessionProfile = State & { active?: Active | null }

export function adaptationEquipment(state: SessionProfile, now: number) {
  const active = state.active
  const { prescription } = currentLimits(state, now, active)
  const ids = new Set([...(active?.entries || []).map(entry => entry.id), ...Object.keys(prescription?.exercises || {})])
  return [...new Set(allExercises(state).filter(ex => ids.has(ex.id)).flatMap(requiredEquipment)
    .concat(active?.coach?.unavailable || []))].sort()
}

export function previewWorkoutAdaptation(state: SessionProfile,
  { now, minutes, skip, unavailable, checkIn, leadingRestSec }: AdaptRequest & { now: number }) {
  const active = state.active
  if (!active?.coach || active.editingWorkoutId || !Number.isFinite(now)
    || (checkIn && checkIn.at > now)
    || (leadingRestSec != null && (!Number.isFinite(leadingRestSec) || leadingRestSec < 0))
    || !Number.isInteger(minutes) || minutes < 0 || minutes > 180) return null

  const kept: Entry[] = active.entries.flatMap(entry => {
    const sets = entry.sets.filter(hasCompletedWork)
    return sets.length ? [{
      ...entry, sets,
      ...(sets.length !== entry.sets.length ? { noProg: true } : {}),
    }] : []
  })
  const nextState = { ...state }
  if (checkIn) {
    try {
      recordCoachEvent(nextState, { ...checkIn, kind: 'checkIn' })
    } catch {
      return null
    }
  }
  const skipped = [...new Set([...(active.coach.skipped || []), ...(skip ? [skip] : [])])]
  unavailable = unavailable ?? active.coach.unavailable ?? []
  const { prescription, exercises } = currentLimits(nextState, now, active)
  const plannedIds = new Set(active.coach.plannedIds ?? active.entries.map(entry => entry.id))
  const minimums = new Map<string, number>()
  for (const id of plannedIds) {
    const minimum = prescription?.exercises?.[id]?.minWorkRows
    const entry = active.entries.find(entry => entry.id === id)
    const done = entry?.sets.filter(row => !isWarmupRow(row) && row.done === true
      && withinRowBounds(row, exercises[id], state.unit, entry.target)).length ?? 0
    if (Number.isInteger(minimum) && minimum > done) minimums.set(id, minimum)
  }
  // Zero minutes still evaluates restrictions and goals for the feedback, with no time to fit a row.
  const proposal = planFromProfile(nextState, { now, day: active.d, minutes: minutes || Number.EPSILON,
    unavailable, remaining: { exclude: skipped, minimums, leadingRestSec } })
  const plannedEntries: Entry[] = proposal.entries
  const entries = kept.filter(entry => !plannedEntries.some(planned => planned.id === entry.id))
  const pausedPartialIds = entries.filter(entry => entry.sets.some(row => row.done !== true)).map(entry => entry.id)
  for (const planned of plannedEntries) {
    plannedIds.add(planned.id)
    const logged = kept.find(entry => entry.id === planned.id)
    const sets = logged?.sets.filter(row => !isSideSet(row) || row.done || !planned.sets.some(candidate =>
      isSideSet(candidate) && (row.sides.L.done ? candidate.sides.L === row.sides.L : candidate.sides.R === row.sides.R)))
    entries.push(logged ? { ...logged, ...planned, sets: [...(sets || []), ...planned.sets], noProg: true } : planned)
  }
  const unfinished = entries.findIndex(entry => !pausedPartialIds.includes(entry.id) && entry.sets.some(row => row.done !== true && !isWarmupRow(row)))
  return {
    active: {
      ...active, entries, cur: Math.max(0, unfinished),
      coach: { minutes, skipped, unavailable, plannedIds: [...plannedIds], pausedPartialIds },
    },
    minutes: proposal.minutes,
    rehab: 'rehab' in proposal ? proposal.rehab : undefined,
    programme: 'programme' in proposal ? proposal.programme : undefined,
    prescriptionRevisions: 'prescriptionRevisions' in proposal ? proposal.prescriptionRevisions : undefined,
    reason: proposal.reason,
    minimumShortfalls: 'minimumShortfalls' in proposal ? proposal.minimumShortfalls : undefined,
    recentActivity: 'recentActivity' in proposal ? proposal.recentActivity : undefined,
    reduced: 'reduced' in proposal && proposal.reduced,
    missedDoses: [...minimums.keys()].filter(id => !plannedEntries.some(entry => entry.id === id)),
    sourceEntries: active.entries,
    sourceCheckpoint: active.coach.at,
    unit: state.unit,
    checkInEvents: checkIn ? nextState.fitnessCoachEvents : null,
  }
}

// Native set ticks and actuals stay available. Prescription edits go through the reviewed
// adaptation so the watch and older sheets cannot bypass the same constraints.
export function coachedEditAllowed(previous: SessionProfile, state: SessionProfile, now: number) {
  const before = previous.active
  const after = state.active
  if (!before?.coach || after?.id !== before.id || before === after) return true
  if (!after.coach || !same(before.coach, after.coach) || before.entries.length !== after.entries.length) return false
  let clinical: ReturnType<typeof currentLimits> | undefined
  const policy = () => clinical ??= currentLimits(state, now, before)
  let rules: ReturnType<typeof readRehabRules> | undefined
  const rehabRules = () => {
    const { prescription } = policy()
    if (rules === undefined) rules = prescription ? readRehabRules(prescription) : null
    return rules
  }
  return before.entries.every((entry, i) => {
    const next = after.entries[i]
    if (!next || entry.id !== next.id || entry.sg !== next.sg || (entry.noProg && !next.noProg)
      || !same(entry.target, next.target) || !same(entry.planned, next.planned) || !same(entry.plan, next.plan)
      || entry.sets.length !== next.sets.length) return false
    let openEdit = false, newCompletion = false
    const sameShape = entry.sets.every((row, j) => {
      const changed = next.sets[j]
      if (!changed || !same(rowShape(row), rowShape(changed))) return false
      const pairs: [SetRow, SetRow][] = isSideSet(row) && isSideSet(changed)
        ? [[row.sides.L, changed.sides.L], [row.sides.R, changed.sides.R]] : [[row, changed]]
      for (const [old, current] of pairs) {
        if (!old.done && current.done) {
          newCompletion = true
          const allowed = policy().exercises[entry.id]
          const timed = (next.target?.mode ?? allowed?.mode) === 'time'
          if (!withinRowBounds(changed, allowed, state.unit, next.target)
            || (!timed && !meetsDose(changed, rehabRules()?.timing.get(entry.id) ?? {}))) return false
        }
        if (!current.done && (old.done || !same(measurements(old), measurements(current)))) openEdit = true
      }
      return true
    })
    if (!sameShape || (!openEdit && !newCompletion)) return sameShape
    const rules = rehabRules()
    const { exercises, prescription, calendar } = policy()
    if (newCompletion) {
      if (!rules || !openRowsWithinLimits(state, before, entry, exercises)) return false
      if (!(rules.dependencies.get(entry.id) || []).every(id => calendar?.linked.has(id) ? calendar.completedInActive.has(id) : prerequisiteDone(before, id, rules, prescription.exercises, state.unit))) return false
    }
    if (entry.target?.calendarOccurrence) {
      const dose = calendar?.available.get(entry.id)
      if (!sameOccurrence(entry.target.calendarOccurrence, dose?.occurrence) || !openDoseAllowed(newCompletion ? entry : next, dose)) return false
    }
    if (rules?.timing.has(entry.id)) {
      // An undone row rejoins the open prescription and must still be eligible.
      const snapshot = newCompletion ? before : after
      const { available } = rehabProgress(state, rules, now, snapshot)
      if (!openDoseAllowed(newCompletion ? entry : next, available.get(entry.id))) return false
    }
    return !openEdit || openRowsWithinLimits(state, after, next, exercises)
  })
}

function rowShape(row: SetRow): unknown {
  const { r, w, sec, min, m, km, speed, incline, level, done, at, rir, rpe, effort, note, tag, tags,
    video, weightOrigin, edited, sides, planSec, jumpHeightCm, rangeOfMotionDeg, movementQuality, ...shape } = row
  return sides ? { ...shape, sides: { L: sides.L && rowShape(sides.L), R: sides.R && rowShape(sides.R) } } : shape
}

const measurements = ({ r, w, sec, min, m, km, speed, incline, level, planSec }: SetRow) =>
  [r, w, sec, min, m, km, speed, incline, level, planSec]

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function openRowsWithinLimits(state: SessionProfile, active: Active, entry: Entry, limits: ReturnType<typeof currentLimits>['exercises']) {
  const open = entry.sets.filter(row => row.done !== true)
  if (!open.length) return true
  const allowed = Object.hasOwn(limits, entry.id) ? limits[entry.id] : null
  const exercise = exOr(entry.id)
  return !!allowed && Number.isInteger(allowed.maxRows) && entry.sets.length <= allowed.maxRows
    && !active.coach?.skipped?.includes(entry.id) && !active.coach?.pausedPartialIds?.includes(entry.id)
    && (entry.target?.coachStimulus == null || entry.target.coachStimulus === allowed.stimulus)
    && !exercise.missing && exAvailable(state, exercise)
    && !requiredEquipment(exercise).some(name => active.coach?.unavailable?.some(item => item.trim().toLowerCase() === name.toLowerCase()))
    && (entry.noProg || (allowed.allowProgression === true && !allowed.reduced))
    && open.every(row => withinRowBounds(row, allowed, state.unit, entry.target, true)
      && (row.planSec == null || withinRowBounds({ ...row, sec: row.planSec }, allowed, state.unit, entry.target, true)))
}

function openDoseAllowed(entry: Entry, dose: {
  minimum: number; count: number; reps?: number; seconds?: number; metres?: number
  occurrence?: unknown; target?: { weight?: number }
} | undefined) {
  const open = entry.sets.filter(row => row.done !== true)
  if (!open.length) return true
  const work = open.filter(row => !isWarmupRow(row))
  if (!dose || work.length !== dose.minimum - dose.count) return false
  const weight = dose.target?.weight
  return work.every(row => {
    if (!meetsDose(row.planSec == null ? row : { ...row, sec: row.planSec }, dose)) return false
    if (!dose.occurrence) return true
    const rows = isSideSet(row) ? [row.sides.L, row.sides.R] : [row]
    return weight != null && rows.every(actual => actual.done || (actual.w != null && Math.abs(actual.w - weight) <= 1e-5))
  })
}

export function coachedWorkNeedsReview(state: SessionProfile, now: number) {
  const active = state.active
  if (!active?.coach) return false
  const { exercises, prescription, calendar } = currentLimits(state, now, active)
  const rules = prescription ? readRehabRules(prescription) : null
  if (!rules) return active.entries.some(entry => entry.sets.some(row => row.done !== true))
  const { available } = rehabProgress(state, rules, now, active)
  const earlier: Entry[] = []
  return active.entries.some(entry => {
    if (active.coach?.pausedPartialIds?.includes(entry.id)) return false
    const open = entry.sets.some(row => row.done !== true)
    const orderingOK = (rules.dependencies.get(entry.id) || []).every(id => earlier.some(previous => previous.id === id))
    earlier.push(entry)
    return open && (!orderingOK || !openRowsWithinLimits(state, active, entry, exercises)
      || (entry.target?.calendarOccurrence && (!sameOccurrence(entry.target.calendarOccurrence, calendar?.available.get(entry.id)?.occurrence)
        || !openDoseAllowed(entry, calendar?.available.get(entry.id))))
      || (rules.timing.has(entry.id) && !openDoseAllowed(entry, available.get(entry.id))))
  })
}

export function coachedWorkoutForHistory(state: SessionProfile, now: number) {
  const active = state.active
  if (!active?.coach) return active
  const { exercises } = currentLimits(state, now)
  return { ...active, entries: active.entries.map(entry => {
    if (entry.noProg) return entry
    const limits = exercises[entry.id]
    const sets = entry.sets.filter(hasCompletedWork)
    return limits?.allowProgression === true && !limits.reduced && sets.length <= limits.maxRows
      && sets.every(row => withinRowBounds(row, limits, state.unit, entry.target) && measurementAllowsProgression(row, limits)) ? entry : { ...entry, noProg: true }
  }) }
}
