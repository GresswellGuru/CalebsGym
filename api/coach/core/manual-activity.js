import { mergeFitnessEvents } from './fitness-events.js'
import { eligibleEvidence } from './evidence.js'
import { groupActivityReports, SPORTS } from './activity-identity.js'

export const NOTE_MAX = 2000

export { SPORTS } from './activity-identity.js'
export const ACTIVITY_MIN_MAX = 24 * 60
export const ACTIVITY_EFFORTS = ['easy', 'moderate', 'hard']
export const SOURCES = ['hc', 'ah', 'import', 'manual', 'or']
const TITLE_MAX = 80

export const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v)
const ISO = /^\d{4}-\d{2}-\d{2}$/
export const roundKm = v => Math.round(v * 100) / 100

/** One stored entry read back: { d, sport, min, km?, at?, title?, src } or null for a cleared or broken one. */
export function readActivity(entry) {
  if (!isMap(entry) || !ISO.test(String(entry.d || ''))) return null
  const day = Date.parse(entry.d + 'T00:00:00Z')
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== entry.d) return null
  const sport = SPORTS.includes(entry.sport) ? entry.sport : 'other'
  const src = SOURCES.includes(entry.src) ? entry.src : 'manual'
  const min = entry.min === null && src === 'manual' && SPORTS.includes(entry.sport)
    ? null : Math.round(Number(entry.min))
  if (min !== null && (!Number.isFinite(min) || min < 1)) return null
  const km = Number(entry.km)
  const at = Number(entry.at)
  const title = typeof entry.title === 'string' ? entry.title.trim().slice(0, TITLE_MAX) : ''
  const note = typeof entry.note === 'string' ? entry.note.trim().slice(0, NOTE_MAX) : ''
  return {
    d: entry.d, sport, min: min === null ? null : Math.min(ACTIVITY_MIN_MAX, min),
    ...(km > 0 && km < 1000 ? { km: roundKm(km) } : {}),
    ...(Number.isFinite(at) && at > 0 ? { at } : {}),
    ...(Number.isFinite(entry.end) && entry.end > at && at > 0 ? { end: entry.end } : {}),
    ...Object.fromEntries(['sourceStart', 'sourceEnd'].flatMap(key =>
      Number.isFinite(entry[key]) && entry[key] > 0 ? [[key, entry[key]]] : [])),
    ...Object.fromEntries(['startOffsetMinutes', 'endOffsetMinutes'].flatMap(key =>
      Number.isInteger(entry[key]) && entry[key] >= -720 && entry[key] <= 840 ? [[key, entry[key]]] : [])),
    ...(Number.isFinite(entry.recordedAt) && entry.recordedAt > 0 ? { recordedAt: entry.recordedAt } : {}),
    ...(ACTIVITY_EFFORTS.includes(entry.effort) ? { effort: entry.effort } : {}),
    ...(Number.isFinite(entry.avgBpm) && entry.avgBpm > 0 ? { avgBpm: entry.avgBpm } : {}),
    ...(Number.isFinite(entry.maxBpm) && entry.maxBpm > 0 ? { maxBpm: entry.maxBpm } : {}),
    ...Object.fromEntries(['origin', 'sourceId', 'clientId', 'capturedVia', 'recordingMethod'].flatMap(key =>
      typeof entry[key] === 'string' && entry[key].trim() ? [[key, entry[key].trim().slice(0, 256)]] : [])),
    ...(title ? { title } : {}),
    ...(note ? { note } : {}),
    ...(Array.isArray(entry.distinctFrom) ? { distinctFrom: [...new Set(entry.distinctFrom.filter(id => typeof id === 'string' && id))].sort() } : {}),
    ...(entry.evidence ? { evidence: entry.evidence } : {}),
    ...(entry.correctionConflict ? { correctionConflict: true } : {}),
    ...(Array.isArray(entry.corrections) ? { corrections: entry.corrections } : {}),
    src,
  }
}

export const isoLocal = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/**
 * Capture through the ordinary profile update. The caller supplies a stable
 * request ID and time. A replay leaves a saved or removed entry alone.
 */
export function captureManualActivity(S, { id, at: recordedAt, activity, via = 'sheet', day = isoLocal(recordedAt) }) {
  if (typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id) || !Number.isFinite(recordedAt) || recordedAt <= 0) return false
  const key = 'm-' + id
  if (Object.hasOwn(S.activities || {}, key)) return false
  const clean = readActivity({ ...activity, src: 'manual', min: activity?.min ?? null, recordedAt, capturedVia: via })
  if (!clean || clean.d > day || clean.at > recordedAt || clean.end > recordedAt) return false
  S.activities = { ...(isMap(S.activities) ? S.activities : {}), [key]: { ...clean, _ts: recordedAt } }
  return true
}

// An aggregate report never invents a date for any individual session. Both
// endpoints are optional together; unaffiliated reports remain qualitative.
export function activityRangeValue(report, now) {
  const { from, to, sport, count, note, utcOffsetMinutes } = report || {}
  if (!SPORTS.includes(sport) || !Number.isInteger(count) || count < 1 || count > 50
    || (note != null && (typeof note !== 'string' || note.length > NOTE_MAX))
    || (utcOffsetMinutes != null && (!Number.isInteger(utcOffsetMinutes) || utcOffsetMinutes < -720 || utcOffsetMinutes > 840))) return null
  const day = value => typeof value === 'string' && ISO.test(value) && Number.isFinite(Date.parse(value))
    && new Date(Date.parse(value)).toISOString().slice(0, 10) === value
  const unknown = from == null && to == null
  if (!unknown && (!day(from) || !day(to) || from > to || Date.parse(to) - Date.parse(from) >= 31 * 86400000
    || Date.parse(to) - (utcOffsetMinutes ?? 840) * 60000 > now)) return null
  return { kind: 'activity-range', sport, count, ...(!unknown ? { from, to, ...(utcOffsetMinutes == null ? {} : { utcOffsetMinutes }) } : {}),
    ...(note?.trim() ? { note: note.trim() } : {}) }
}

export function captureActivityRange(state, { id, at, report, via = 'sheet' }) {
  if (typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id) || !Number.isFinite(at) || at <= 0) return false
  const value = activityRangeValue(report, at)
  const eventId = 'activity-range-' + id
  if (!value || (Array.isArray(state.fitnessCoachEvents) && state.fitnessCoachEvents.some(event => event.id === eventId))) return false
  const epoch = Number(state.resetAt) || 0
  state.fitnessCoachEvents = mergeFitnessEvents(epoch, state.fitnessCoachEvents, [{ id: eventId,
    kind: 'hqHistorical', at, epoch, value: { ...value, recordedAt: at, capturedVia: via }, provenance: { via } }])
  return true
}

// Keep the original timed identity through corrections and deletions. A report
// from a device that was offline can arrive after either operation.
function timedIdentity(a) {
  if (!a?.at) return null
  const { sport, src, at, end, min, origin, sourceId, clientId } = a
  return {
    sport, src, at, min, ...(end ? { end } : {}),
    ...(origin ? { origin } : {}), ...(sourceId ? { sourceId } : {}), ...(clientId ? { clientId } : {}),
  }
}

export function activityGroups(map) {
  if (!isMap(map)) return []
  const rows = Object.entries(map).flatMap(([id, raw]) => {
    const activity = readActivity(raw)
    return activity ? [{ id, ...activity, _ts: Number(raw._ts) || 0 }] : []
  })
  return groupActivityReports(map, rows)
}

/**
 * S.activities with `id` set to `activity`, stamped `now`. Null (or an unusable one) clears it with
 * a stamped removal, so the removal syncs.
 */
export function withActivity(map, id, activity, now = Date.now()) {
  const clean = activity ? readActivity(activity) : null
  const out = { ...(isMap(map) ? map : {}) }
  const current = readActivity(out[id])
  const identity = out[id]?.originalTime ?? timedIdentity(current)
  const group = current && activityGroups(map).find(rows => rows.some(row => row.id === id))
  // A correction can change the matching time or sport. Keep the original
  // reports attached to the corrected entry using their existing map keys.
  if (group && clean) {
    for (const row of group) {
      if (row.id !== id) out[row.id] = { ...out[row.id], duplicateOf: id, _ts: now }
    }
  } else if (group) {
    for (const row of group) {
      const removed = out[row.id]?.originalTime ?? timedIdentity(row)
      out[row.id] = removed ? { removed, _ts: now } : { _ts: now }
    }
  }
  return {
    ...out,
    [id]: clean ? { ...clean, ...(identity ? { originalTime: identity } : {}), ...(out[id]?.matchReviews ? { matchReviews: out[id].matchReviews } : {}), _ts: now }
      : identity ? { removed: identity, _ts: now } : { _ts: now },
  }
}

// Native edits and explicitly reviewed connector corrections share one audit.
// The original timed identity stays attached even when reviewed fields change.
export function correctActivity(map, id, activity, { actor, now }) {
  const before = readActivity(map?.[id]), after = readActivity(activity)
  if (!before || !after) return null
  const updated = withActivity(map, id, after, now)
  const fields = ['d', 'sport', 'min', 'at', 'end', 'effort', 'note', 'km']
    .filter(field => (before[field] ?? null) !== (after[field] ?? null))
  if (fields.length) updated[id].corrections = [...(map[id].corrections || []), { actor, at: now,
    before: Object.fromEntries(fields.map(field => [field, before[field] ?? null])),
    changes: Object.fromEntries(fields.map(field => [field, after[field] ?? null])),
  }]
  return updated
}

// Date-only similarity is a review candidate even if the reported durations differ.
// The source records remain distinct until the owner identifies the matching pair.
export function activityMatchCandidates(groups, activity) {
  if (!activity || activity.at || activity.src !== 'manual' || !eligibleEvidence(activity)) return []
  const distinct = new Set(activity.distinctFrom || [])
  return groups.filter(group => group.every(row => row.src !== 'manual')
    && !group.some(row => distinct.has(row.id) && !activity.matchConflict))
    .map(group => group.find(eligibleEvidence)).filter(row => row && row.d === activity.d && row.sport === activity.sport)
}

export function qualifiedActivityGroups(groups, { includeUnresolved = false } = {}) {
  const qualified = groups.filter(group => includeUnresolved || !group.some(row => row.matchConflict))
    .map(group => group.filter(eligibleEvidence)).filter(group => group.length)
  if (includeUnresolved) return qualified
  return qualified.filter(group => group.length > 1 || !activityMatchCandidates(qualified, group[0]).length)
}

export function linkActivityReports(map, manualId, importedId, now, same = true) {
  const groups = activityGroups(map)
  const manual = groups.flat().find(row => row.id === manualId && row.src === 'manual')
  const conflict = manual?.matchConflict && (map[importedId]?.duplicateOf === manualId || map[manualId]?.matchReviews?.[importedId]?.decision === 'conflict')
  if (!conflict && !activityMatchCandidates(groups, manual).some(row => row.id === importedId)) return null
  const imported = groups.find(group => group.some(row => row.id === importedId))
  if (!imported || imported.some(row => row.src === 'manual')) return null
  const matchReviews = { ...map[manualId].matchReviews, ...Object.fromEntries(imported.map(row => [row.id, { at: now, decision: same ? 'same' : 'distinct' }])) }
  if (!same) {
    const distinctFrom = [...new Set([...(manual.distinctFrom || []), ...imported.map(row => row.id)])].sort()
    return { ...map, [manualId]: { ...map[manualId], distinctFrom, matchReviews, _ts: now } }
  }
  return { ...map, [manualId]: { ...map[manualId], matchReviews, _ts: now }, ...Object.fromEntries(imported.map(row => [row.id, { ...map[row.id], duplicateOf: manualId, _ts: now }])) }
}
