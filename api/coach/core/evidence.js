import { SPORTS } from './activity-identity.js';

// Invalidated records stay in history. A valid clinician-limited actual can
// still count as evidence even if native progression is disabled.
export function eligibleEvidence(record) {
  return record != null && !record.correctionConflict && !isClassified(record);
}

const isClassified = record => ['test', 'invalid'].includes(record?.evidence?.classification);

function hasMeasuredDose(row) {
  if (!row) return false;
  if (row.sides) return measuredWork(row.sides.L) || measuredWork(row.sides.R);
  return ['r', 'sec', 'min', 'm', 'km'].some(field => Number.isFinite(row[field]) && row[field] > 0);
}

function warmupRow(row) {
  return row?.phase != null && row.phase !== ''
    ? typeof row.phase === 'string' && ['warmup', 'warm-up', 'warm_up'].includes(row.phase.trim().toLowerCase())
    : row?.warmup === true;
}

export function measuredWork(row) {
  if (row?.done !== true || warmupRow(row)) return false;
  return hasMeasuredDose(row);
}

// Native historical progression also recognises a measured zero-rep failure and
// old unilateral aggregate completion flags. Clinical dose qualification uses
// measuredWork, which requires positive completed actuals.
export function recordedWork(row) {
  if (row?.done !== true || warmupRow(row)) return false;
  return [row, row.sides?.L, row.sides?.R].some(value => value
    && ['r', 'sec', 'min', 'm', 'km'].some(field => Number.isFinite(value[field]) && value[field] >= 0));
}

// A classification is a targeted, monotonic exclusion. Preserve the actual
// measurements and source record, and stamp the edit for ordinary profile sync.
export function classifyEvidence(state, { record, id, classification, reason }, { actor, now }) {
  if (!['test', 'invalid'].includes(classification) || typeof reason !== 'string'
    || reason.trim().length === 0 || reason.length > 500 || typeof id !== 'string') return false;
  const evidence = { classification, reason: reason.trim(), actor, at: now };
  if (record === 'workout') {
    const index = (state.workouts || []).findIndex(workout => workout.id === id);
    if (index < 0) return false;
    const old = state.workouts[index];
    if (isClassified(old)) return old.evidence.classification === classification && old.evidence.reason === evidence.reason;
    state.workouts = state.workouts.map((workout, i) => i === index ? { ...workout, evidence, _ts: now } : workout);
    return true;
  }
  if (record === 'activity' && Object.hasOwn(state.activities || {}, id) && state.activities[id].d) {
    const old = state.activities[id];
    if (isClassified(old)) return old.evidence.classification === classification && old.evidence.reason === evidence.reason;
    state.activities = { ...state.activities, [id]: { ...old, evidence, _ts: now } };
    return true;
  }
  return false;
}

const workoutFields = new Set(['r', 'w', 'sec', 'm', 'min', 'speed', 'km', 'jumpHeightCm', 'rangeOfMotionDeg', 'movementQuality']);
const activityFields = new Set(['d', 'sport', 'at', 'end', 'min', 'note', 'km', 'effort']);

function correctionTarget(record, correction) {
  if (!Array.isArray(record.entries)) return correction.entry == null ? { row: record, fields: activityFields } : null;
  if (!Number.isInteger(correction.entry) || !Number.isInteger(correction.row)) return null;
  const entries = record.entries;
  const select = (entry, set) => {
    const side = correction.side;
    const row = side == null ? set : ['L', 'R'].includes(side) ? set?.sides?.[side] : null;
    return row?.done === true && !row.sides ? { entry, row, fields: workoutFields } : null;
  };
  if (correction.sid) {
    const matches = entries.flatMap(entry => entry?.id === correction.exerciseId && Array.isArray(entry.sets)
      ? entry.sets.filter(set => set?.sid === correction.sid).map(set => select(entry, set)).filter(Boolean) : []);
    return matches.length === 1 ? matches[0] : null;
  }
  const entry = entries[correction.entry], set = entry?.sets?.[correction.row];
  return entry?.id === correction.exerciseId && entries.length === correction.entryCount
    && entry.sets?.length === correction.rowCount ? select(entry, set) : null;
}

// A classified record and independently reviewed actual corrections must survive
// a newer ordinary edit, including one made by a client unaware of this metadata.
export function preserveEvidenceAudit(record, unit, ...copies) {
  if (!record?.d) return false;
  const before = JSON.stringify([record.evidence, record.corrections, record.correctionConflict, record.originalTime, record.distinctFrom, record.matchReviews]);
  const excluded = [record, ...copies].filter(isClassified);
  excluded.sort((a, b) => (b.evidence.at || 0) - (a.evidence.at || 0)
    || JSON.stringify(a.evidence).localeCompare(JSON.stringify(b.evidence)));
  if (excluded.length) record.evidence = { ...excluded[0].evidence };
  if (copies.some(copy => copy?.correctionConflict)) record.correctionConflict = true;
  const distinct = [...new Set([record, ...copies].flatMap(copy => Array.isArray(copy?.distinctFrom)
    ? copy.distinctFrom.filter(id => typeof id === 'string' && id) : []))].sort();
  if (distinct.length) record.distinctFrom = distinct;
  const reviews = {};
  for (const copy of [record, ...copies]) {
    for (const [id, review] of Object.entries(copy?.matchReviews || {})) {
      if (!Number.isFinite(review?.at) || !['same', 'distinct', 'conflict'].includes(review.decision)) continue;
      if (!Object.hasOwn(reviews, id) || reviews[id].at < review.at) {
        Object.defineProperty(reviews, id, { value: review, enumerable: true, configurable: true, writable: true });
      } else if (reviews[id].at === review.at && reviews[id].decision !== review.decision) {
        reviews[id] = { at: review.at, decision: 'conflict' };
      }
    }
  }
  if (Object.keys(reviews).length) record.matchReviews = reviews;
  if (!record.originalTime) {
    const source = copies.find(copy => copy?.originalTime && Array.isArray(copy.corrections) && copy.corrections.length);
    if (source) record.originalTime = { ...source.originalTime };
  }
  const known = new Set((Array.isArray(record.corrections) ? record.corrections : []).map(correction => JSON.stringify(correction)));
  const corrections = new Map([record, ...copies].flatMap(item => Array.isArray(item?.corrections)
    ? item.corrections.map(correction => [JSON.stringify(correction), correction]) : []));
  const ordered = [...corrections.entries()].sort(([a, first], [b, second]) =>
    (first?.at || 0) - (second?.at || 0) || a.localeCompare(b));
  const latest = new Map();
  const destination = correction => JSON.stringify([correction.sid ?? correction.entry, correction.sid ? null : correction.row, correction.side]);
  for (const [key, correction] of ordered) {
    if (!correction || typeof correction !== 'object' || !Number.isFinite(correction.at)
      || !correction.changes || typeof correction.changes !== 'object' || Array.isArray(correction.changes)) {
      record.correctionConflict = true;
      continue;
    }
    for (const field of Object.keys(correction.changes)) {
      const id = destination(correction) + field;
      const values = latest.get(id)?.values || [];
      latest.set(id, { key, correction, field, values: [...values, correction.before?.[field] ?? null, correction.changes[field] ?? null] });
    }
  }
  let changed = false;
  for (const { key, correction, field, values } of latest.values()) {
    if (known.has(key)) continue;
    const target = correctionTarget(record, correction);
    const value = correction.changes[field];
    const optionalActual = ['jumpHeightCm', 'rangeOfMotionDeg', 'movementQuality'].includes(field);
    const valid = value === null && optionalActual ? true
      : field === 'movementQuality' ? typeof value === 'string' && value.trim().length > 0 && value.length <= 500
      : field === 'd' ? (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      && Number.isFinite(Date.parse(value)) && new Date(Date.parse(value)).toISOString().slice(0, 10) === value)
      : field === 'sport' ? SPORTS.includes(value)
      : field === 'note' ? value === null || typeof value === 'string' && value.length <= 2000
      : field === 'effort' ? value === null || ['easy', 'moderate', 'hard'].includes(value)
      : (value === null && ['min', 'at', 'end', 'km'].includes(field) && !target?.entry) || (Number.isFinite(value) && value >= 0);
    if (!target || !target.fields.has(field) || !valid || (field === 'w' && correction.unit && correction.unit !== unit)
      || !values.includes(target.row[field] ?? null)) {
      record.correctionConflict = true;
      continue;
    }
    if (target.row[field] !== correction.changes[field]) {
      if (value === null && optionalActual) delete target.row[field];
      else target.row[field] = value;
      changed = true;
    }
    if (target.entry && !target.entry.noProg) { target.entry.noProg = true; changed = true; }
  }
  if (ordered.length) record.corrections = ordered.map(([, correction]) => correction);
  return changed || before !== JSON.stringify([record.evidence, record.corrections, record.correctionConflict, record.originalTime, record.distinctFrom, record.matchReviews]);
}
