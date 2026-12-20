// Invalidated records stay in history. A valid clinician-limited actual can
// still count as evidence even if native progression is disabled.
export function eligibleEvidence(record) {
  return record != null && !['test', 'invalid'].includes(record.evidence?.classification);
}

function hasMeasuredDose(row) {
  if (!row) return false;
  if (row.sides) return measuredWork(row.sides.L) || measuredWork(row.sides.R);
  return ['r', 'sec', 'min', 'm', 'km'].some(field => Number.isFinite(row[field]) && row[field] > 0);
}

export function measuredWork(row) {
  const warmup = row?.phase != null && row.phase !== ''
    ? typeof row.phase === 'string' && ['warmup', 'warm-up', 'warm_up'].includes(row.phase.trim().toLowerCase())
    : row?.warmup === true;
  if (row?.done !== true || warmup) return false;
  return hasMeasuredDose(row);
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
    if (!eligibleEvidence(old)) return old.evidence.classification === classification && old.evidence.reason === evidence.reason;
    state.workouts = state.workouts.map((workout, i) => i === index ? { ...workout, evidence, _ts: now } : workout);
    return true;
  }
  if (record === 'activity' && Object.hasOwn(state.activities || {}, id) && state.activities[id].d) {
    const old = state.activities[id];
    if (!eligibleEvidence(old)) return old.evidence.classification === classification && old.evidence.reason === evidence.reason;
    state.activities = { ...state.activities, [id]: { ...old, evidence, _ts: now } };
    return true;
  }
  return false;
}

// The exclusion is independently monotonic; a later edit of the record or an
// older client omitting the field cannot silently restore its eligibility.
export function preserveEvidenceAudit(record, ...copies) {
  if (!record?.d) return false;
  const before = JSON.stringify([record.evidence, record.corrections]);
  const excluded = [record, ...copies].filter(item => item && !eligibleEvidence(item));
  excluded.sort((a, b) => (b.evidence.at || 0) - (a.evidence.at || 0)
    || JSON.stringify(a.evidence).localeCompare(JSON.stringify(b.evidence)));
  if (excluded.length) record.evidence = { ...excluded[0].evidence };
  const corrections = new Map([record, ...copies].flatMap(item => Array.isArray(item?.corrections)
    ? item.corrections.map(correction => [JSON.stringify(correction), correction]) : []));
  if (corrections.size) record.corrections = [...corrections.entries()]
    .sort(([a, first], [b, second]) => (first?.at || 0) - (second?.at || 0) || a.localeCompare(b))
    .map(([, correction]) => correction);
  return before !== JSON.stringify([record.evidence, record.corrections]);
}
