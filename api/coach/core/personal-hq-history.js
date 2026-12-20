import { classifyEvidence } from './evidence.js';
import { measurementFields, validMeasurement, validMovementQuality } from './exercise-measurements.js';
import { libraryHas } from './library.js';
import { activityGroups, activityMatchCandidates, linkActivityReports, captureManualActivity, readActivity, withActivity, SPORTS } from './manual-activity.js';
import { coachRevisionAt, historicalReports } from './fitness-profile.js';
import { readRehabRules } from './rehab-rules.js';

const DAY = 86400000;
const MINUTE = 60000;
const iso = at => new Date(at).toISOString().slice(0, 10);
export const validDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
  && Number.isFinite(Date.parse(day)) && iso(Date.parse(day)) === day;
export const only = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).every(key => keys.includes(key));
const invalid = error => ({ status: 400, body: { code: 'invalid-input', error } });
const conflict = error => ({ status: 409, body: { code: 'history-conflict', error } });
const statuses = ['complete', 'partial', 'missed'];

function range({ from, to, utcOffsetMinutes = 0 }, now) {
  if (!validDay(from) || !validDay(to) || from > to || !Number.isInteger(utcOffsetMinutes)
    || utcOffsetMinutes < -720 || utcOffsetMinutes > 840) return null;
  const offset = utcOffsetMinutes * MINUTE;
  const start = Date.parse(from) - offset, end = Date.parse(to) - offset + DAY;
  if (end - start > 31 * DAY || end - DAY > now) return null;
  return { from, to, start, end: Math.min(end, now), offset };
}

function scheduleFor(state, period) {
  const boundaries = [...new Set([period.start, period.end, ...(state.fitnessCoachEvents || [])
    .filter(event => ['prescription', 'goals'].includes(event.kind) && event.at > period.start && event.at < period.end)
    .map(event => event.at)])].sort((a, b) => a - b);
  const slots = new Map(), versions = [], gaps = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i], end = boundaries[i + 1];
    const prescription = coachRevisionAt(state, 'prescription', start);
    const goals = coachRevisionAt(state, 'goals', start);
    versions.push({ start, end, prescriptionId: prescription?.id ?? null, goalsId: goals?.id ?? null,
      goals: goals?.value ?? null, validUntil: prescription?.value?.validUntil ?? null });
    const rules = prescription && Number.isFinite(prescription.value?.validUntil) && readRehabRules(prescription.value);
    if (!rules || start >= prescription.value.validUntil) {
      gaps.push({ start, end });
      continue;
    }
    if (prescription.value.validUntil < end) gaps.push({ start: prescription.value.validUntil, end });
    for (const [exerciseId, dose] of rules.timing) {
      let opensAt = dose.startsAt + Math.max(0, Math.ceil((start - dose.startsAt) / dose.interval)) * dose.interval;
      // Goals may change inside a slot. Only a prescription change invalidates it.
      for (; opensAt < end; opensAt += dose.interval) {
        const closesAt = opensAt + dose.window;
        if (closesAt > Math.min(period.end, prescription.value.validUntil)
          || coachRevisionAt(state, 'prescription', closesAt - 1)?.id !== prescription.id) continue;
        if (slots.size >= 500) return null;
        const id = JSON.stringify([prescription.id, exerciseId, opensAt]);
        slots.set(id, { exerciseId, opensAt, closesAt, prescriptionId: prescription.id,
          prescribedRows: dose.minimum, prescribedTarget: dose.target });
      }
    }
  }
  return { schedule: [...slots.values()], versions, gaps };
}

export function personalHqHistory(state, body, now) {
  const period = range(body, now);
  if (!period) return invalid('Supply a past or current date range of up to 31 days and a valid UTC offset.');
  const schedule = scheduleFor(state, period);
  if (!schedule) return invalid('The date range contains too many scheduled windows. Use a shorter range.');
  const onDay = d => d >= period.from && d <= period.to;
  const reports = historicalReports(state);
  const groups = activityGroups(state.activities).filter(group => onDay(group[0].d));
  const activities = groups.flat();
  const matches = [];
  for (const group of groups) {
    const [activity] = group;
    if (group.length > 1 || activity.at || activity.src !== 'manual') continue;
    const candidates = activityMatchCandidates(groups, activity).map(candidate => candidate.id);
    if (candidates.length) matches.push({ id: activity.id, candidates });
  }
  return { status: 200, body: {
    ...schedule, activities, matches,
    workouts: (state.workouts || []).filter(workout => onDay(workout.d)),
    rehabReports: reports.filter(report => report.kind === 'rehab' && report.opensAt >= period.start && report.opensAt < period.end),
    activityRanges: reports.filter(report => report.kind === 'activity-range' && report.from <= period.to && report.to >= period.from),
  } };
}

function rehabReports(state, operation, now) {
  if (!only(operation, ['kind', 'from', 'to', 'utcOffsetMinutes', 'status', 'exceptions'])
    || !statuses.includes(operation.status) || (operation.exceptions != null && !Array.isArray(operation.exceptions)))
    return invalid('Supply a date range, completion status and optional window exceptions.');
  const result = personalHqHistory(state, operation, now);
  if (result.status !== 200) return result;
  if (result.body.gaps.length) return conflict('Part of this period has missing, expired or competing historical prescriptions. Split the range or clarify it.');
  const bySlot = new Map(result.body.schedule.map(slot => [JSON.stringify([slot.exerciseId, slot.opensAt]), operation.status]));
  if (!bySlot.size) return conflict('There are no completed scheduling windows in this range.');
  const exceptions = new Set();
  for (const exception of operation.exceptions ?? []) {
    const key = JSON.stringify([exception?.exerciseId, exception?.opensAt]);
    if (!only(exception, ['exerciseId', 'opensAt', 'status']) || !bySlot.has(key)
      || exceptions.has(key) || !statuses.includes(exception.status)) return invalid('Each exception must identify a distinct listed window and status.');
    exceptions.add(key);
    bySlot.set(key, exception.status);
  }
  return result.body.schedule.map(({ prescribedRows, prescribedTarget, ...slot }) => ({
    ...slot, kind: 'rehab', status: bySlot.get(JSON.stringify([slot.exerciseId, slot.opensAt])),
  }));
}

const rowRanges = { r: [1, 1000], w: [0, 3000], sec: [0.1, 86400], m: [0.01, 100000], min: [0.01, 1440], speed: [0, 100], km: [0.01, 1000] };
const observationFields = [...measurementFields, 'movementQuality'];
const actualFields = [...Object.keys(rowRanges), ...observationFields];
const trackingModes = { r: 'reps', sec: 'time', m: 'distance', min: 'cardio' };
const trackingFields = Object.keys(trackingModes);

function validActual(field, value) {
  if (field === 'movementQuality') return validMovementQuality(value);
  if (measurementFields.includes(field)) return validMeasurement(field, value);
  const bounds = Object.hasOwn(rowRanges, field) && rowRanges[field];
  return bounds && Number.isFinite(value) && value >= bounds[0] && value <= bounds[1]
    && (field !== 'r' || Number.isInteger(value));
}

function nativeHistoricalWorkout(state, op, id, now) {
  if (!only(op, ['kind', 'd', 'start', 'end', 'name', 'unit', 'entries']) || !validDay(op.d)
    || op.d > iso(now + 14 * 60 * MINUTE) || !Array.isArray(op.entries) || !op.entries.length || op.entries.length > 30
    || (op.name != null && (typeof op.name !== 'string' || op.name.length > 80))
    || (op.unit != null && !['kg', 'lb'].includes(op.unit))) return null;
  const midnight = Date.parse(op.d);
  if (op.start != null || op.end != null) {
    if (!Number.isSafeInteger(op.start) || !Number.isSafeInteger(op.end) || op.start > op.end
      || op.end > now || op.end - op.start > DAY || op.start < midnight - 14 * 60 * MINUTE
      || op.start >= midnight + DAY + 12 * 60 * MINUTE) return null;
  }
  const unit = state.unit === 'lb' ? 'lb' : 'kg';
  const factor = op.unit === unit ? 1 : unit === 'lb' ? 1 / 0.45359237 : 0.45359237;
  const entries = [];
  for (const entry of op.entries) {
    if (!only(entry, ['id', 'sets']) || typeof entry.id !== 'string'
      || !(libraryHas(entry.id) || state.customEx?.some(ex => ex.id === entry.id))
      || !Array.isArray(entry.sets) || !entry.sets.length || entry.sets.length > 40) return null;
    const sets = [];
    const modes = new Set();
    for (const row of entry.sets) {
      if (!only(row, actualFields) || ![...trackingFields, ...measurementFields].some(field => Object.hasOwn(row, field))
        || !Object.entries(row).every(([field, value]) => validActual(field, value))
        || (row.w != null && !op.unit)) return null;
      const fields = trackingFields.filter(field => Object.hasOwn(row, field));
      if (fields.length > 1 || ((row.speed != null || row.km != null) && row.min == null)) return null;
      if (fields.length) modes.add(trackingModes[fields[0]]);
      sets.push({ ...row, ...(row.w != null ? { w: row.w * factor } : {}), done: true });
    }
    if (modes.size > 1) return null;
    const [mode] = modes;
    entries.push({ id: entry.id, sets, target: { id: entry.id, ...(mode ? { mode } : {}) }, noProg: true });
  }
  return { id, d: op.d, ...(op.start != null ? { start: op.start, end: op.end } : {}),
    ...(op.name ? { name: op.name } : {}), reported: true, excludeFromProgression: true, entries };
}

function correctWorkout(state, op, { actor, now }) {
  const index = (state.workouts || []).findIndex(workout => workout.id === op.id);
  if (index < 0) return conflict('Choose a workout in the current profile.');
  const workout = state.workouts[index], entry = workout.entries?.[op.entry], set = entry?.sets?.[op.row];
  const side = op.side;
  const row = side == null ? set : set?.sides?.[side];
  const fields = workout.reported === true && side == null ? actualFields : observationFields;
  if (!only(op, ['kind', 'id', 'entry', 'row', 'side', 'changes'])
    || !Number.isInteger(op.entry) || !Number.isInteger(op.row) || !row?.done || row.sides
    || (set?.sides ? !['L', 'R'].includes(side) : side != null)
    || !only(op.changes, fields) || !Object.keys(op.changes).length
    || !Object.entries(op.changes).every(([field, value]) => (value === null && observationFields.includes(field)) || validActual(field, value)))
    return invalid('Choose a completed set and provide a valid correction. Use profile units for load.');
  const corrected = { ...row, ...op.changes };
  for (const field of observationFields) if (corrected[field] === null) delete corrected[field];
  if (workout.reported === true && (trackingFields.some(field => Object.hasOwn(op.changes, field)
    && trackingModes[field] !== entry.target?.mode)
    || ((Object.hasOwn(op.changes, 'speed') || Object.hasOwn(op.changes, 'km')) && corrected.min == null)))
    return invalid('Corrections must use the recorded tracking mode. Cardio speed and distance require duration.');
  const entries = workout.entries.map((item, i) => i !== op.entry ? item : { ...item, noProg: true,
    sets: item.sets.map((set, j) => j !== op.row ? set : side == null ? corrected : { ...set, sides: { ...set.sides, [side]: corrected } }) });
  const correction = { actor, at: now, entry: op.entry, row: op.row,
    exerciseId: entry.id, entryCount: workout.entries.length, rowCount: entry.sets.length,
    ...(set.sid ? { sid: set.sid } : {}), ...(side != null ? { side } : {}), unit: state.unit === 'lb' ? 'lb' : 'kg',
    before: Object.fromEntries(Object.keys(op.changes).map(field => [field, row[field] ?? null])),
    changes: op.changes };
  state.workouts = state.workouts.map((item, i) => i === index
    ? { ...item, entries, corrections: [...(item.corrections || []), correction] } : item);
  return null;
}

export function applyHistoryBatch(next, body, { actor, now, canCorrect }, id, normalizeActivity) {
  if (!Array.isArray(body.operations) || !body.operations.length || body.operations.length > 50)
    return invalid('Supply between 1 and 50 history operations.');
  const evidence = historicalReports(next);
  const rehabKey = report => JSON.stringify([report.prescriptionId, report.exerciseId, report.opensAt]);
  const known = new Map(evidence.filter(report => report.kind === 'rehab').map(report => [rehabKey(report), report.status]));
  const events = [], records = [];
  const append = value => {
    const eventId = id + '-e' + events.length;
    events.push({ id: eventId, kind: 'hqHistorical', at: now, epoch: Number(next.resetAt) || 0,
      value: { ...value, recordedAt: now }, provenance: { via: 'personal-hq', actor } });
    records.push(eventId);
  };
  for (const [index, op] of body.operations.entries()) {
    const itemId = id + '-a' + index;
    switch (op?.kind) {
      case 'activity': {
        if (!normalizeActivity(op.activity, now)) return invalid('Supply valid completed activity details.');
        if (!captureManualActivity(next, { id: itemId, at: now, activity: op.activity, via: 'personal-hq', day: iso(now + 14 * 60 * MINUTE) }))
          return conflict('That activity identity is already in use.');
        records.push('m-' + itemId);
        break;
      }
      case 'activity-range': {
        if (!only(op, ['kind', 'sport', 'count', 'from', 'to', 'utcOffsetMinutes'])
          || !range(op, now) || !SPORTS.includes(op.sport) || !Number.isInteger(op.count) || op.count < 1 || op.count > 50)
          return invalid('Supply a valid date range, sport and count for undated activity.');
        append(op);
        break;
      }
      case 'rehab': {
        const reports = rehabReports(next, op, now);
        if (!Array.isArray(reports)) return reports;
        for (const report of reports) {
          const key = rehabKey(report);
          if (known.has(key)) {
            if (known.get(key) !== report.status) return conflict('A different status already exists for this rehabilitation window.');
            continue;
          }
          known.set(key, report.status);
          append(report);
        }
        break;
      }
      case 'workout': {
        const workout = nativeHistoricalWorkout(next, op, itemId, now);
        if (!workout) return invalid('Provide a known exercise and recorded set measurements, with both workout times or neither.');
        if ((next.workouts || []).some(old => old.id === itemId || (workout.start != null && old.start === workout.start)))
          return conflict('A workout with that identity or start already exists. Review it before logging another.');
        next.workouts = [...(next.workouts || []), workout].sort((a, b) => a.d.localeCompare(b.d) || (a.start ?? 0) - (b.start ?? 0));
        records.push(itemId);
        break;
      }
      case 'classify-evidence': {
        if (!canCorrect) return { status: 403, body: { code: 'scope', error: 'Fitness history correction scope required.' } };
        if (!only(op, ['kind', 'record', 'id', 'classification', 'reason'])
          || !classifyEvidence(next, op, { actor, now })) return conflict('Choose an existing record and provide a classification and reason.');
        records.push(op.id);
        break;
      }
      case 'correct-workout': {
        if (!canCorrect) return { status: 403, body: { code: 'scope', error: 'Fitness history correction scope required.' } };
        const error = correctWorkout(next, op, { actor, now });
        if (error) return error;
        records.push(op.id);
        break;
      }
      case 'link-activity': {
        if (!canCorrect) return { status: 403, body: { code: 'scope', error: 'Fitness history correction scope required.' } };
        const linked = linkActivityReports(next.activities, op.id, op.importedId, now);
        if (!linked) return conflict('Choose a listed manual and imported pair for the same session.');
        next.activities = linked;
        records.push(op.id);
        break;
      }
      case 'correct-activity': {
        if (!canCorrect) return { status: 403, body: { code: 'scope', error: 'Fitness history correction scope required.' } };
        const old = typeof op.id === 'string' && Object.hasOwn(next.activities || {}, op.id) && next.activities[op.id];
        if (!old || old.src !== 'manual' || old.duplicateOf || !readActivity(old)) return conflict('Choose an existing primary manual activity.');
        if (!only(op.changes, ['min', 'note', 'km', 'effort']) || !Object.keys(op.changes).length)
          return invalid('Supply a non-destructive correction to duration, distance, effort or note.');
        const activity = Object.fromEntries(['d', 'sport', 'min', 'at', 'effort', 'note', 'km']
          .filter(field => old[field] != null).map(field => [field, old[field]]));
        const corrected = { ...activity, ...op.changes };
        if (!normalizeActivity(corrected, now)) return invalid('Supply valid corrected activity details.');
        next.activities = withActivity(next.activities, op.id, { ...old, ...corrected }, now);
        next.activities[op.id].corrections = [...(old.corrections || []), {
          actor, at: now, before: Object.fromEntries(Object.keys(op.changes).map(field => [field, old[field] ?? null])),
          changes: op.changes,
        }];
        records.push(op.id);
        break;
      }
      default:
        return invalid('Unsupported history operation.');
    }
    if (events.length > 500) return invalid('Split this batch into smaller date ranges.');
  }
  return { events, records };
}
