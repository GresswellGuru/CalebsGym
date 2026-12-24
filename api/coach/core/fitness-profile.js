import { mergeFitnessEvents } from './fitness-events.js'
import { calendarProgramme, programmeLinksValid, suppressProgrammeSchedule } from './rehab-programme.js'

// A JSON null with an explicit confirmation is open-ended. Missing or unknown
// validity stays closed. A real timestamp always takes precedence in old records.
export function validityEnd(validUntil, openEnded) {
  if (Number.isFinite(validUntil)) return validUntil
  return validUntil === null && openEnded === true ? Infinity : null
}

const hasApprovalBounds = value => [value?.priorLimits, value?.exercises, value?.priorBlocks, value?.blocks]
  .some(bounds => Object.keys(bounds || {}).length > 0)

export function usesDirectProgrammeApproval(value) {
  return value?.programme?.directApproval === true && !hasApprovalBounds(value)
}

export function hasInheritedApproval(state) {
  return eventsOf(state).some(event => event.kind === 'prescription' && hasApprovalBounds(event.value))
}

// Legacy exercise blocks inherit their prior approval window. Direct calendar
// approvals and independently prescribed sports can use the programme window.
export function calendarValidityEnd(value, independentSport = false) {
  const end = validityEnd(value?.validUntil, value?.openEnded)
  const prior = validityEnd(value?.priorValidUntil, value?.priorOpenEnded)
  if (end === null || usesDirectProgrammeApproval(value)) return end
  if (prior === null) return independentSport && value.priorValidUntil == null && value.priorOpenEnded !== true ? end : null
  return Math.min(end, prior)
}

const kinds = ['goals', 'personalGoals', 'prescription', 'checkIn']
const epochOf = state => Number(state.resetAt) || 0
const eventsOf = state => mergeFitnessEvents(epochOf(state), state.fitnessCoachEvents)
const swellingValues = ['less', 'same', 'more', 'unknown']

function heads(events, kind) {
  const records = events.filter(event => event.kind === kind)
  const replaced = new Set(records.flatMap(event => Array.isArray(event.parents) ? event.parents : []))
  return records.filter(event => !replaced.has(event.id))
}

function hasConflict(events, kind, current) {
  const records = events.filter(event => event.kind === kind)
  const byId = new Map(records.map(event => [event.id, event]))
  if (current.length > 1 || byId.size !== records.length) return true
  const waiting = new Map(), children = new Map(), ready = []
  for (const event of records) {
    if (!Array.isArray(event.parents) || event.parents.some(id => !byId.has(id))) return true
    waiting.set(event.id, event.parents.length)
    if (!event.parents.length) ready.push(event.id)
    for (const parent of event.parents) {
      if (!children.has(parent)) children.set(parent, [])
      children.get(parent).push(event.id)
    }
  }
  let visited = 0
  while (ready.length) {
    const id = ready.pop()
    visited++
    for (const child of children.get(id) || []) {
      const count = waiting.get(child) - 1
      waiting.set(child, count)
      if (!count) ready.push(child)
    }
  }
  return visited !== records.length
}

function checkInValid(value) {
  return (value?.pain === null || (Number.isInteger(value?.pain) && value.pain >= 0 && value.pain <= 10))
    && swellingValues.includes(value.swelling)
}

// Call in the ordinary profile update transaction. Clinical conflicts require the caller to
// explicitly name every head that was reviewed. A fresh observation can replace prior reports.
export function recordCoachEvent(state, { kind, value, id, at, resolves = [], provenance = undefined }) {
  if (!kinds.includes(kind) || typeof id !== 'string' || !id || !Number.isFinite(at)
    || (kind === 'checkIn' && !checkInValid(value))
    || (['goals', 'personalGoals'].includes(kind) && !Array.isArray(value))
    || (kind === 'prescription' && (!value?.exercises || ((validityEnd(value.validUntil, value.openEnded) === null && !(value.programme && value.validUntil === null))
      || (value.openEnded === true && value.validUntil !== null)
      || (value.priorOpenEnded === true && value.priorValidUntil !== null))
      || (value.programme !== undefined && (!programmeLinksValid(state, value.programme) || Object.keys(value.exercises).length)))))
    throw new Error('Invalid fitness coach record')
  const events = eventsOf(state)
  if (events.some(event => event.id === id)) throw new Error('Fitness coach event ID already exists')
  const current = heads(events, kind)
  const parents = current.map(event => event.id).sort()
  if (kind === 'prescription' && value.programme?.directApproval === true
    && (!usesDirectProgrammeApproval(value) || events.some(event => event.kind === 'prescription' && hasApprovalBounds(event.value))))
    throw new Error('Existing clinical approvals must be retained')

  if (kind !== 'checkIn' && hasConflict(events, kind, current)
    && !(parents.length > 1 && JSON.stringify([...resolves].sort()) === JSON.stringify(parents)))
    throw new Error('Review competing fitness coach records before replacing them')
  if (kind === 'checkIn' && current.some(event => at <= event.at))
    throw new Error('Check-in must be newer than the latest observation')
  state.fitnessCoachEvents = mergeFitnessEvents(epochOf(state), events, [
    { kind, id, at, parents, epoch: epochOf(state), value, ...(provenance ? { provenance } : {}) },
  ])
  if (kind === 'prescription' && value.programme) suppressProgrammeSchedule(state)
}

export function readCoachProfile(state, now) {
  const events = eventsOf(state)
  const current = Object.fromEntries(kinds.map(kind => [kind, heads(events, kind)]))
  const conflicts = kinds.filter(kind => hasConflict(events, kind, current[kind]))
  const value = kind => conflicts.includes(kind) ? null : current[kind][0]?.value ?? null
  const prescription = value('prescription')
  const observation = value('checkIn')
  const at = observation ? current.checkIn[0].at : null
  const maxAge = prescription?.maxCheckInAgeMs
  let status = 'fresh'
  if (conflicts.includes('checkIn')) status = 'conflict'
  else if (!observation) status = 'missing'
  else if (!Number.isFinite(at) || at > now || (Number.isFinite(maxAge) && maxAge > 0 && now - at >= maxAge)) status = 'stale'
  // Without a clinical freshness window, observations remain recorded but cannot clear recovery rules.
  else if (!(Number.isFinite(maxAge) && maxAge > 0)) status = 'unassessed'
  else if (!checkInValid(observation) || observation.pain === null || observation.swelling === 'unknown') status = 'unknown'
  const programme = prescription?.programme
    ? calendarProgramme(prescription.programme, current.prescription[0].id, now, validityEnd(prescription.validUntil, prescription.openEnded), state)
    : conflicts.includes('prescription') && current.prescription.some(event => event.value?.programme)
      ? { status: 'conflict', occurrences: [] } : null
  return {
    ...(programme ? { programme } : {}),
    goals: value('goals'), personalGoals: value('personalGoals'), prescription, conflicts, recovery: { status, at, observation },
    prescriptionRevisions: current.prescription.map(event => event.id),
  }
}

// Resolve the version in effect at a reported instant using event ancestry. A
// branch or missing ancestor leaves that part of the history unresolvable.
export function coachRevisionAt(state, kind, at) {
  const events = eventsOf(state).filter(event => event.kind === kind && Number.isFinite(event.at) && event.at <= at)
  const current = heads(events, kind)
  return hasConflict(events, kind, current) ? null : current[0] ?? null
}

export function historicalReports(state) {
  return eventsOf(state).filter(event => event.kind === 'hqHistorical').map(event => ({ id: event.id, ...event.value }))
}
