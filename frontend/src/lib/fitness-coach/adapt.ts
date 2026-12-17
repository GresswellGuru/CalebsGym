import type { Entry, SetRow, State, Workout } from '../../types/model.ts'
import type { Exercise } from '../../types/library.ts'
import { allExercises, exOr } from '../exercises.ts'
import { accessoriesOf, exAvailable, kitOf } from '../equipment.js'
import { hasCompletedWork, isWarmupRow } from '../workout-model.ts'
import { currentLimits, planFromProfile } from './plan.js'
import { prerequisiteDone, readRehabRules, rehabProgress, withinRowBounds } from './rehab.js'
import { readCoachProfile, recordCoachEvent } from './profile.js'

type Swelling = 'unknown' | 'less' | 'same' | 'more'
type CoachCheckIn = { pain: number | null; swelling: Swelling }
type CoachSession = {
  minutes: number
  at?: number
  skipped?: string[]
  unavailable?: string[]
  plannedIds?: string[]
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

function equipmentFor(ex: Exercise) {
  return [...new Set([ex.eq, ...accessoriesOf(ex), ...kitOf(ex)]
    .filter((name): name is string => typeof name === 'string' && !!name && name !== 'body weight'))]
}

export function adaptationEquipment(state: SessionProfile, now: number) {
  const active = state.active
  if (!active?.coach) return []
  const { prescription } = readCoachProfile(state, now)
  const ids = new Set([...active.entries.map(entry => entry.id), ...Object.keys(prescription?.exercises || {})])
  return [...new Set([...ids].flatMap(id => equipmentFor(exOr(id)))
    .concat(active.coach.unavailable || []))].sort()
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
  const missing = new Set(unavailable)
  const exclude = missing.size ? skipped.concat(allExercises(state)
    .filter(ex => equipmentFor(ex).some(name => missing.has(name))).map(ex => ex.id)) : skipped
  const { prescription } = readCoachProfile(nextState, now)
  const plannedIds = new Set(active.coach.plannedIds ?? active.entries.map(entry => entry.id))
  const minimums = new Map<string, number>()
  for (const id of plannedIds) {
    const minimum = prescription?.exercises?.[id]?.minWorkRows
    const done = active.entries.find(entry => entry.id === id)?.sets
      .filter(row => !isWarmupRow(row) && row.done === true && (row.r ?? 0) > 0).length ?? 0
    if (Number.isInteger(minimum) && minimum > done) minimums.set(id, minimum)
  }
  // Zero minutes still evaluates restrictions and goals for the feedback, with no time to fit a row.
  const proposal = planFromProfile(nextState, { now, day: active.d, minutes: minutes || Number.EPSILON,
    remaining: { exclude, minimums, leadingRestSec } })
  const plannedEntries: Entry[] = proposal.entries
  const entries = kept.filter(entry => !plannedEntries.some(planned => planned.id === entry.id))
  for (const planned of plannedEntries) {
    plannedIds.add(planned.id)
    const logged = kept.find(entry => entry.id === planned.id)
    entries.push(logged ? { ...logged, ...planned, sets: [...logged.sets, ...planned.sets], noProg: true } : planned)
  }
  const unfinished = entries.findIndex(entry => entry.sets.some(row => !hasCompletedWork(row) && !isWarmupRow(row)))
  return {
    active: {
      ...active, entries, cur: Math.max(0, unfinished),
      coach: { minutes, skipped, unavailable, plannedIds: [...plannedIds] },
    },
    minutes: proposal.minutes,
    rehab: 'rehab' in proposal ? proposal.rehab : undefined,
    prescriptionRevisions: 'prescriptionRevisions' in proposal ? proposal.prescriptionRevisions : undefined,
    reason: proposal.reason,
    minimumShortfalls: 'minimumShortfalls' in proposal ? proposal.minimumShortfalls : undefined,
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
  const policy = () => clinical ??= currentLimits(state, now)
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
      if (!hasCompletedWork(row) && hasCompletedWork(changed)) newCompletion = true
      if (!hasCompletedWork(changed) && (hasCompletedWork(row) || row.r !== changed.r || row.w !== changed.w)) openEdit = true
      return true
    })
    if (!sameShape || (!openEdit && !newCompletion)) return sameShape
    const rules = rehabRules()
    const { exercises, prescription } = policy()
    if (newCompletion) {
      if (!rules || !openRowsWithinLimits(state, before, entry, exercises)) return false
      if (!(rules.dependencies.get(entry.id) || []).every(id => prerequisiteDone(before, id, rules, prescription.exercises, state.unit))) return false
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

function rowShape(row: SetRow) {
  const { r, w, done, at, rir, rpe, effort, note, tag, tags, video, weightOrigin, edited, ...shape } = row
  return shape
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function openRowsWithinLimits(state: SessionProfile, active: Active, entry: Entry, limits: ReturnType<typeof currentLimits>['exercises']) {
  const open = entry.sets.filter(row => !hasCompletedWork(row))
  if (!open.length) return true
  const allowed = Object.hasOwn(limits, entry.id) ? limits[entry.id] : null
  const exercise = exOr(entry.id)
  return !!allowed && Number.isInteger(allowed.maxRows) && entry.sets.length <= allowed.maxRows
    && !exercise.missing && exAvailable(state, exercise)
    && !equipmentFor(exercise).some(name => active.coach?.unavailable?.includes(name))
    && (entry.noProg || (allowed.allowProgression === true && allowed.reducedKg == null))
    && open.every(row => withinRowBounds(row, allowed, state.unit))
}

function openDoseAllowed(entry: Entry, dose: { minimum: number; count: number; reps: number } | undefined) {
  const open = entry.sets.filter(row => !hasCompletedWork(row))
  if (!open.length) return true
  const work = open.filter(row => !isWarmupRow(row))
  return !!dose && work.length === dose.minimum - dose.count && work.every(row => (row.r ?? 0) >= dose.reps)
}

export function coachedWorkNeedsReview(state: SessionProfile, now: number) {
  const active = state.active
  if (!active?.coach) return false
  const { exercises, prescription } = currentLimits(state, now)
  const rules = prescription ? readRehabRules(prescription) : null
  if (!rules) return active.entries.some(entry => entry.sets.some(row => !hasCompletedWork(row)))
  const { available } = rehabProgress(state, rules, now, active)
  const earlier: Entry[] = []
  return active.entries.some(entry => {
    const open = entry.sets.some(row => !hasCompletedWork(row))
    const orderingOK = (rules.dependencies.get(entry.id) || []).every(id => earlier.some(previous => previous.id === id))
    earlier.push(entry)
    return open && (!orderingOK || !openRowsWithinLimits(state, active, entry, exercises)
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
    return limits?.allowProgression === true && limits.reducedKg == null && sets.length <= limits.maxRows
      && sets.every(row => withinRowBounds(row, limits, state.unit)) ? entry : { ...entry, noProg: true }
  }) }
}
