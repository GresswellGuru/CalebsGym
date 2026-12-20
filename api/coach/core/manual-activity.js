import { groupActivityReports } from './activity-identity.js'

export const NOTE_MAX = 2000

export const SPORTS = ['run', 'ride', 'swim', 'hike', 'row', 'ski', 'football', 'racket', 'ball', 'climb', 'fight', 'yoga', 'dance', 'walk', 'skateboard', 'work', 'other']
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
    ...(Number.isFinite(entry.recordedAt) && entry.recordedAt > 0 ? { recordedAt: entry.recordedAt } : {}),
    ...(ACTIVITY_EFFORTS.includes(entry.effort) ? { effort: entry.effort } : {}),
    ...(Number.isFinite(entry.avgBpm) && entry.avgBpm > 0 ? { avgBpm: entry.avgBpm } : {}),
    ...(Number.isFinite(entry.maxBpm) && entry.maxBpm > 0 ? { maxBpm: entry.maxBpm } : {}),
    ...Object.fromEntries(['origin', 'sourceId', 'clientId', 'capturedVia', 'recordingMethod'].flatMap(key =>
      typeof entry[key] === 'string' && entry[key].trim() ? [[key, entry[key].trim().slice(0, 256)]] : [])),
    ...(title ? { title } : {}),
    ...(note ? { note } : {}),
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
    [id]: clean ? { ...clean, ...(identity ? { originalTime: identity } : {}), _ts: now }
      : identity ? { removed: identity, _ts: now } : { _ts: now },
  }
}

// Date-only similarity is a review candidate. A person identifies the particular
// pair before either report contributes to the same session.
export function activityMatchCandidates(groups, activity) {
  if (!activity || activity.at || activity.src !== 'manual') return []
  return groups.filter(group => group.length === 1).map(([row]) => row)
    .filter(row => row.src !== 'manual' && row.d === activity.d && row.sport === activity.sport
      && (activity.min == null || row.min == null || activity.min === row.min))
}

export function linkActivityReports(map, manualId, importedId, now) {
  const groups = activityGroups(map)
  const manual = groups.find(group => group.length === 1 && group[0].id === manualId)?.[0]
  if (!activityMatchCandidates(groups, manual).some(row => row.id === importedId)) return null
  return { ...map, [importedId]: { ...map[importedId], duplicateOf: manualId, _ts: now } }
}
