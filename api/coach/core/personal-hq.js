import { applyProgrammeTransition } from '../../../frontend/src/lib/fitness-coach/programme-transition.js';
import { reviewProgramme } from '../../../frontend/src/lib/fitness-coach/programme-review.js';
import { directEdit } from './direct-edits.js';
import { createHash, createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { captureManualActivity, SPORTS, ACTIVITY_EFFORTS, ACTIVITY_MIN_MAX } from './manual-activity.js';
import { canonical, mergeFitnessEvents } from './fitness-events.js';
import { applyHistoryBatch, validDay, only } from './personal-hq-history.js';
import { recordCoachEvent, readCoachProfile } from './fitness-profile.js';

const MINUTE = 60000;
const bounded = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const fail = (status, code, error) => ({ status, body: { code, error } });
const ok = body => ({ status: 200, body });
const invalid = error => fail(400, 'invalid-input', error);
const epoch = state => Number(state.resetAt) || 0;
const revision = state => ({ revision: state._rev || 0, wid: state._wid || null });
const stale = state => ({ status: 409, body: { code: 'stale-revision', error: 'Read the current profile and review the change again.', ...revision(state) } });
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const validId = id => typeof id === 'string' && /^[\w-]{1,80}$/.test(id);
// Only planning inputs. Receipts and historical observations stay on the server.
export function planningState(state, now) {
  const { fitnessCoachEvents, ...inputs } = Object.fromEntries(Object.entries(state).filter(([key]) =>
    PLANNING_KEYS.has(key)));
  // Preserve event graph semantics for the shared planner, including competing heads.
  return {
    ...revision(state), syncedAt: state._ts || null, serverTime: now,
    state: {
      ...inputs,
      fitnessCoachEvents: mergeFitnessEvents(epoch(state), fitnessCoachEvents).filter(event => event.kind !== 'hqReceipt'),
    },
  };
}

const PLANNING_KEYS = new Set([
  'fitnessCoachEvents', 'resetAt', 'unit', 'workouts', 'activities', 'customEx', 'bodyweight',
  'exWeights', 'sessionTargets', 'routines', 'loadKind', 'barWeights', 'restSec', 'nextRestSec',
  'warmupRestSec', 'activityRecovery', 'equipProfiles', 'activeEquipId', 'equipFilterOn', 'bench',
  'favEx', 'modules', 'warmupAuto', 'warmupRamp', 'startFrom', 'lastFrom', 'progDefault',
  'plates', 'dumbbells', 'dbLoad', 'stackWeights', 'programme', 'programmes',
  'deloadCycle', 'weekStart', 'exUnit', 'barDefaults',
]);

function goalChange(state, change, now) {
  if (change?.kind === 'stage-transition') {
    const review = reviewProgramme(state, now);
    if (!only(change, ['kind', 'revisionId', 'nextStage']) || review?.status !== 'ready-for-stage-review'
      || review.revisionId !== change.revisionId || review.nextStage !== change.nextStage)
      return fail(409, 'review-required', 'Review the exact current stage and qualifying evidence.');
    return { index: 0, before: { label: 'Rehabilitation stage', stage: review.stage }, after: { label: 'Rehabilitation stage', stage: review.nextStage } };
  }
  if (!only(change, ['index', 'priority', 'minimum', 'ideal'])
    || !Number.isInteger(change.index) || !['priority', 'minimum', 'ideal'].some(key => Object.hasOwn(change, key)))
    return invalid('Supply a goal index and at least one of priority, minimum or ideal.');
  const { goals, conflicts, prescription } = readCoachProfile(state, now);
  if (conflicts.includes('prescription') || conflicts.includes('goals'))
    return fail(409, 'review-required', 'Resolve competing goals or clinician prescriptions in CalebsGym.');
  const before = Array.isArray(goals) && goals[change.index];
  if (!before || !Array.isArray(before.exerciseIds)) return invalid('Goal index is unavailable or the goal needs review.');
  const { index, ...updates } = change;
  const after = { ...before, ...updates };
  if (!bounded(after.priority, Number.EPSILON, 1000) || !bounded(after.ideal, Number.EPSILON, 1e9)
    || !bounded(after.minimum ?? 0, 0, after.ideal)) return invalid('Goal priority and ideal must be positive and the minimum must fit within the ideal.');
  if (digest(before) === digest(after)) return invalid('The proposed goal already has those values.');
  // Targets remain subordinate to current clinical constraints. Leave prescribed goal targets
  // to the clinician review path, including when the prescription has expired.
  if (before.clinicianControlled || before.stimulus === 'rehab' || before.exerciseIds?.some(id =>
    (prescription?.priorLimits ?? prescription?.exercises)?.[id]?.rehab !== undefined
    || prescription?.programme?.stages?.some(stage => stage.blocks.some(block => block.dose?.exercises?.some(ex => ex.id === id)))))
    return fail(409, 'restriction-conflict', 'This goal includes prescribed rehabilitation. Review it through the clinician workflow.');
  return { index, before, after, goals: goals.map((goal, i) => i === index ? after : goal) };
}

function validActivity(a, now) {
  return !(!only(a, ['d', 'sport', 'min', 'at', 'effort', 'note', 'km']) || !validDay(a.d)
        || !SPORTS.includes(a.sport) || (a.min != null && (!Number.isInteger(a.min) || !bounded(a.min, 1, ACTIVITY_MIN_MAX)))
        || (a.effort !== undefined && !ACTIVITY_EFFORTS.includes(a.effort))
        || (a.note !== undefined && (typeof a.note !== 'string' || a.note.length > 2000))
        || (a.km !== undefined && !bounded(a.km, 0.01, 999.99))
        || (a.at !== undefined && (!Number.isSafeInteger(a.at) || !bounded(a.at, 1, now)
          || a.at + (a.min ?? 0) * MINUTE > now
          || Math.abs(Date.parse(a.d) - a.at) >= 40 * 60 * MINUTE)))
}

export function personalHq(secret) {
  const mac = data => createHmac('sha256', secret).update('personal-hq-v1:').update(data).digest('base64url');
  const sign = value => {
    const data = Buffer.from(JSON.stringify(value)).toString('base64url');
    return data + '.' + mac(data);
  };
  const open = token => {
    if (typeof token !== 'string' || token.length > 4096 || !/^[\w-]+\.[\w-]{43}$/.test(token)) return null;
    const [data, signature] = token.split('.');
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(mac(data)))) return null;
    try { return JSON.parse(Buffer.from(data, 'base64url')); } catch { return null; }
  };

  function review(state, body, uid, now, approve) {
    const proposal = open(body.proposal);
    if (!proposal || proposal.kind !== 'proposal' || proposal.uid !== uid || proposal.exp <= now)
      return fail(403, 'invalid-proposal', 'The proposal is invalid or expired.');
    if (proposal.revision !== revision(state).revision || proposal.wid !== revision(state).wid
      || proposal.epoch !== epoch(state)) return stale(state);
    const change = goalChange(state, proposal.change, now);
    if (change.status) return change;
    const { index, before, after } = change;
    const reviewId = digest(proposal);
    if (!approve) return ok({ reviewId, index, before, after, revision: proposal.revision, wid: proposal.wid, expiresAt: proposal.exp });
    if (body.reviewId !== reviewId) return invalid('Review the exact proposal before approving it.');
    if (proposal.change.kind === 'stage-transition' && (body.stageSync?.revision !== proposal.revision || body.stageSync?.wid !== proposal.wid)) return invalid('Sync the owner device and review the exact stage revision first.');
    return ok({ approval: sign({ ...proposal, kind: 'approval', approvedAt: now }), expiresAt: proposal.exp });
  }

  function mutate(state, body, { uid, actor, now, canCorrect }) {
    const { action, requestId, approval } = body;
    const direct = ['save-goal', 'save-exercise', 'save-routine'].includes(action);
    const immutable = action === 'apply' ? open(approval) : null;
    if (action === 'apply' && (!immutable || immutable.kind !== 'approval' || immutable.uid !== uid
      || immutable.actor !== actor || immutable.epoch !== epoch(state)))
      return fail(403, 'approval-required', 'Approve this proposal in the signed-in CalebsGym review.');
    const key = action === 'apply' ? immutable.id : requestId;
    if (!validId(key)) return invalid('Supply a stable requestId of 1–80 letters, digits, underscores or hyphens.');
    const id = 'hq-' + key;
    const receiptId = 'hq-receipt-' + key;
    const fingerprint = digest(action === 'apply' ? immutable : { action, activity: body.activity, observation: body.observation, operations: body.operations, ...(direct ? { goal: body.goal, index: body.index, exercise: body.exercise, routine: body.routine, routineId: body.routineId } : {}) });
    const events = mergeFitnessEvents(epoch(state), state.fitnessCoachEvents);
    const past = events.filter(event => event.kind === 'hqReceipt' && event.id === receiptId);
    if (past.length) {
      if (past.length !== 1 || past[0].value.fingerprint !== fingerprint || past[0].value.actor !== actor)
        return fail(409, 'idempotency-conflict', 'That request ID already represents a different write.');
      const { fingerprint: _hash, actor: _actor, ...receipt } = past[0].value;
      return ok({ ...receipt, ...revision(state), replayed: true });
    }
    if (action === 'apply' && immutable.exp <= now)
      return fail(403, 'approval-expired', 'Request and review a new proposal.');
    const expected = immutable || body;
    if (!Number.isSafeInteger(expected.revision) || expected.revision < 0) return invalid('Supply the revision you read.');
    if (expected.revision !== revision(state).revision || (expected.wid ?? null) !== revision(state).wid
      || (immutable && body.revision !== immutable.revision)) return stale(state);
    const next = { ...(direct ? structuredClone(state) : state), _ts: Math.max(now, (Number(state._ts) || 0) + 1) };
    const provenance = { via: 'personal-hq', actor, recordedAt: now };
    let recordId = id;
    let historical, edit;
    if (direct) {
      edit = directEdit(next, body, { now, provenance, id });
      if (edit.status) return edit;
    } else if (action === 'history-batch') {
      historical = applyHistoryBatch(next, body, { actor, now, canCorrect }, id, validActivity);
      if (historical.status) return historical;
    } else if (action === 'activity') {
      const a = body.activity;
      if (!validActivity(a, now))
        return invalid('Supply a valid activity date, sport and completed activity details.');
      const latestDay = new Date(now + 14 * 60 * MINUTE).toISOString().slice(0, 10);
      if (!captureManualActivity(next, { id, at: now, activity: a, via: provenance.via, day: latestDay }))
        return fail(409, 'activity-conflict', 'The activity date or identity conflicts with the current profile.');
      recordId = 'm-' + id;
    } else if (action === 'recovery') {
      const o = body.observation;
      if (!only(o, ['at', 'pain', 'swelling']) || !Number.isSafeInteger(o.at) || !bounded(o.at, epoch(state) + 1, now)
        || !(o.pain === null || (Number.isInteger(o.pain) && bounded(o.pain, 0, 10)))
        || !['less', 'same', 'more', 'unknown'].includes(o.swelling))
        return invalid('Supply an observation timestamp, pain (0–10 or null), and swelling relative to baseline.');
      try {
        recordCoachEvent(next, { kind: 'checkIn', id, at: o.at, value: { pain: o.pain, swelling: o.swelling }, provenance });
      } catch {
        return fail(409, 'observation-conflict', 'The observation must be newer than the current check-in.');
      }
    } else {
      const change = goalChange(state, immutable.change, now);
      if (change.status) return change;
      if (immutable.change.kind === 'stage-transition') {
        const transition = applyProgrammeTransition(next, { now, expectedRevision: immutable.change.revisionId, epoch: epoch(state), synced: true, explicitApproval: true });
        if (!transition.applied) return fail(409, 'review-required', 'Stage transition needs a fresh review.');
      } else recordCoachEvent(next, { kind: 'goals', id, at: now, value: change.goals, provenance: { ...provenance, approvedAt: immutable.approvedAt } });
    }
    const receipt = { id: recordId, action, recordedAt: now, ...(historical ? { records: historical.records } : {}), ...(edit || {}) };
    next.fitnessCoachEvents = mergeFitnessEvents(epoch(state), next.fitnessCoachEvents, [
      ...(historical?.events ?? []),
      { kind: 'hqReceipt', id: receiptId, at: now, epoch: epoch(state), value: { ...receipt, fingerprint, actor } },
    ]);
    return { next, receipt };
  }

  return {
    review,
    mutate,
    propose(state, body, { uid, actor, now }) {
      if (body.revision !== revision(state).revision || (body.wid ?? null) !== revision(state).wid) return stale(state);
      const change = goalChange(state, body.change, now);
      if (change.status) return change;
      const exp = now + 15 * MINUTE;
      const proposal = sign({ kind: 'proposal', id: randomUUID(), uid, actor, ...revision(state),
        epoch: epoch(state), exp, change: body.change });
      return ok({ proposal, before: change.before, after: change.after, ...revision(state), expiresAt: exp });
    },
  };
}
