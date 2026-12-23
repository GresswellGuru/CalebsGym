import { toleranceReport } from '../../../frontend/src/lib/fitness-coach/programme-review.js';
import { currentLimits } from '../../../frontend/src/lib/fitness-coach/plan.js';
import { calendarProgress, occurrenceLink, sameOccurrence } from '../../../frontend/src/lib/fitness-coach/calendar-rehab.js';
import { calendarProgramme, programmeDayBoundary, programmeExerciseIds, validProgramme } from './rehab-programme.js';
import { eligibleEvidence, measuredWork, classifyEvidence } from './evidence.js';
import { measurementFields, validMeasurement, validMovementQuality } from './exercise-measurements.js';
import { libraryHas } from './library.js';
import { activityGroups, qualifiedActivityGroups, activityMatchCandidates, linkActivityReports, captureManualActivity, activityRangeValue, readActivity, correctActivity, SPORTS } from './manual-activity.js';
import { calendarValidityEnd, validityEnd, coachRevisionAt, historicalReports } from './fitness-profile.js';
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
      goals: goals?.value ?? null, validUntil: prescription?.value?.validUntil ?? null, openEnded: validityEnd(prescription?.value?.validUntil, prescription?.value?.openEnded) === Infinity });
    const raw = prescription?.value;
    const linked = validProgramme(raw?.programme) ? programmeExerciseIds(state, raw.programme) : null;
    const value = linked ? { ...raw, blocks: raw.priorBlocks || {},
      exercises: Object.fromEntries(Object.entries(raw.priorLimits || {}).map(([id, limits]) => {
        if (!linked.has(id)) return [id, limits];
        const { rehab, ...other } = limits;
        return [id, other];
      })) } : raw;
    const expiry = linked ? calendarValidityEnd(raw) : validityEnd(raw?.validUntil, raw?.openEnded);
    const rules = value && expiry !== null && readRehabRules(value);
    if (!rules || start >= expiry) {
      gaps.push({ start, end });
      continue;
    }
    if (expiry < end) gaps.push({ start: expiry, end });
    for (const [exerciseId, dose] of rules.timing) {
      let opensAt = dose.startsAt + Math.max(0, Math.ceil((start - dose.startsAt) / dose.interval)) * dose.interval;
      // Goals may change inside a slot. Only a prescription change invalidates it.
      for (; opensAt < end; opensAt += dose.interval) {
        const closesAt = opensAt + dose.window;
        if (closesAt > Math.min(period.end, expiry)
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

function programmeOccurrences(state, from, to, now) {
  const result = [];
  const events = (state.fitnessCoachEvents || []).filter(event => event.kind === 'prescription'
    && event.epoch === (Number(state.resetAt) || 0) && Number.isFinite(event.at));
  for (const event of events.filter(item => validProgramme(item.value?.programme))) {
    const value = event.value.programme;
    for (let date = Date.parse(from); date <= Date.parse(to); date += DAY) {
      const day = iso(date);
      const midnight = programmeDayBoundary(value.timeZone, day);
      const nextMidnight = programmeDayBoundary(value.timeZone, iso(date + DAY));
      const start = Math.max(midnight, event.at);
      const nextRevision = events.filter(other => other.at > start && coachRevisionAt(state, 'prescription', other.at)?.id !== event.id)
        .reduce((earliest, other) => Math.min(earliest, other.at), Infinity);
      const expiry = validityEnd(event.value.validUntil, event.value.openEnded);
      if (expiry === null) continue;
      const end = Math.min(nextMidnight, expiry, nextRevision);
      if (start >= end || start > now || coachRevisionAt(state, 'prescription', start)?.id !== event.id) continue;
      const at = Math.min(now, end - 1);
      const programme = calendarProgramme(value, event.id, at, expiry, state);
      const snapshot = end > now && at === now ? currentLimits(state, now)
        : calendarProgress(state, { prescription: event.value, programme, recovery: { status: 'unknown' } }, at, null,
          { historical: true, evidenceNow: now, closed: end <= now });
      result.push(...snapshot.programme.occurrences.map(occurrence => ({ ...occurrence, opensAt: start, closesAt: end })));
      if (result.length > 500) return null;
    }
  }
  return result;
}

function reviewedOccurrence(state, operation, now) {
  const link = operation.occurrence;
  if (!only(link, ['id', 'revisionId', 'activationId', 'blockId', 'day']) || !validDay(link.day)) return null;
  return programmeOccurrences(state, link.day, link.day, now)?.find(occurrence => sameOccurrence(occurrence, link)) ?? null;
}

export function personalHqHistory(state, body, now) {
  const period = range(body, now);
  if (!period) return invalid('Supply a past or current date range of up to 31 days and a valid UTC offset.');
  const schedule = scheduleFor(state, period);
  if (!schedule) return invalid('The date range contains too many scheduled windows. Use a shorter range.');
  const onDay = d => d >= period.from && d <= period.to;
  const reports = historicalReports(state);
  const calendarOccurrences = programmeOccurrences(state, period.from, period.to, now);
  if (!calendarOccurrences) return invalid('The date range contains too many calendar occurrences. Use a shorter range.');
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
    ...schedule, calendarOccurrences, activities, matches,
    workouts: (state.workouts || []).filter(workout => onDay(workout.d)),
    calendarReports: reports.filter(report => ['calendar-rehab', 'calendar-attribution'].includes(report.kind) && onDay(report.occurrence?.day)),
    rehabReports: reports.filter(report => report.kind === 'rehab' && report.opensAt >= period.start && report.opensAt < period.end),
    activityRanges: reports.filter(report => report.kind === 'activity-range' && (report.from == null || report.from <= period.to && report.to >= period.from)),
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
        const value = activityRangeValue(op, now);
        if (!only(op, ['kind', 'sport', 'count', 'from', 'to', 'utcOffsetMinutes', 'note']) || !value)
          return invalid('Supply a sport and count with a valid date range or both dates unknown.');
        append({ ...value, capturedVia: 'personal-hq' });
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
      case 'tolerance': {
        if (!only(op, ['kind', 'revisionId', 'sport', 'from', 'to', 'tolerated'])) return invalid('Supply a dated tolerance report.');
        const report = toleranceReport(next, op, now);
        if (!report) return conflict('Review the current programme and tolerance period first.');
        append(report);
        break;
      }
      case 'calendar-rehab': {
        if (!only(op, ['kind', 'occurrence', 'status']) || !statuses.includes(op.status)) return invalid('Supply one reviewed calendar occurrence and report status.');
        const occurrence = reviewedOccurrence(next, op, now);
        if (!occurrence) return conflict('Review the listed occurrence and its prescription revision first.');
        const past = [...evidence, ...events.map(event => event.value)].filter(report => report.kind === 'calendar-rehab' && sameOccurrence(report.occurrence, occurrence));
        if (past.some(report => report.status !== op.status)) return conflict('A different report already exists for this occurrence.');
        if (!past.length) append({ kind: op.kind, occurrence: occurrenceLink(occurrence), status: op.status });
        break;
      }
      case 'calendar-attribution': {
        if (!canCorrect) return { status: 403, body: { code: 'scope', error: 'Fitness history correction scope required.' } };
        if (!only(op, ['kind', 'occurrence', 'record', 'recordId', 'exerciseId']) || !['workout', 'activity'].includes(op.record)) return invalid('Supply a reviewed occurrence and an exact actual record identity.');
        const occurrence = reviewedOccurrence(next, op, now);
        if (!occurrence?.block.dose) return conflict('Choose a confirmed occurrence from history.');
        const aliases = op.record === 'activity' ? activityGroups(next.activities).find(group => group.some(item => item.id === op.recordId))?.map(item => item.id) || [op.recordId] : [op.recordId];
        const existing = [...evidence, ...events.map(event => event.value)].filter(report => report.kind === 'calendar-attribution' && report.record === op.record
          && aliases.includes(report.recordId) && report.exerciseId === op.exerciseId);
        if (existing.some(report => !sameOccurrence(report.occurrence, occurrence))) return conflict('This actual already has another occurrence attribution.');
        if (existing.length) break;
        const revision = (next.fitnessCoachEvents || []).find(event => event.id === occurrence.revisionId && event.kind === 'prescription');
        const approvalEnd = calendarValidityEnd(revision?.value, op.record === 'activity');
        if (approvalEnd === null) return conflict('Confirmed prescription validity is required for attribution.');
        const expiry = Math.min(occurrence.closesAt, approvalEnd);
        if (revision?.value?.programme?.hold) return conflict('A held programme cannot qualify prescribed actuals. Keep ordinary logging available.');
        if (op.record === 'workout') {
          const workout = (next.workouts || []).find(item => item.id === op.recordId);
          const entries = workout?.entries?.filter(entry => entry.id === op.exerciseId);
          if (!eligibleEvidence(workout) || !Number.isFinite(workout.start) || !Number.isFinite(workout.end)
            || workout.start < occurrence.opensAt || workout.end > Math.min(expiry, now)
            || entries?.length !== 1 || !entries[0].sets?.some(measuredWork) || entries[0].target?.calendarOccurrence
            || !occurrence.block.dose.exercises?.some(ex => ex.id === op.exerciseId)) return conflict('Choose an eligible, precisely dated, unlinked exercise actual for this dose.');
        } else {
          const group = qualifiedActivityGroups(activityGroups(next.activities)).find(items => items.some(item => item.id === op.recordId));
          const activity = group?.[0]?.id === op.recordId ? next.activities?.[op.recordId] : null;
          const end = activity?.end ?? (activity?.at + activity?.min * MINUTE);
          if (op.exerciseId || occurrence.block.sport !== 'cycling' || !eligibleEvidence(activity) || activity.duplicateOf || activity.sport !== 'ride'
            || !Number.isFinite(activity.at) || !Number.isFinite(activity.min) || activity.min <= 0 || !(end > activity.at)
            || activity.at < occurrence.opensAt || end > Math.min(expiry, now)) return conflict('Choose a measured, precisely dated, unlinked cycling actual.');
        }
        append({ kind: op.kind, occurrence: occurrenceLink(occurrence), record: op.record, recordId: op.recordId, ...(op.exerciseId ? { exerciseId: op.exerciseId } : {}) });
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
      case 'link-activity':
      case 'distinct-activity': {
        if (!canCorrect) return { status: 403, body: { code: 'scope', error: 'Fitness history correction scope required.' } };
        if (!only(op, ['kind', 'id', 'importedId']) || typeof op.id !== 'string' || typeof op.importedId !== 'string')
          return invalid('Supply the listed activity report identifiers.');
        const linked = linkActivityReports(next.activities, op.id, op.importedId, now, op.kind === 'link-activity');
        if (!linked) return conflict('Choose a listed manual and imported report pair.');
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
        const revised = correctActivity(next.activities, op.id, { ...old, ...corrected }, { actor, now });
        if (!revised) return conflict('Choose an existing activity for correction.');
        next.activities = revised;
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
