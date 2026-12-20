import { eligibleEvidence, measuredWork } from './evidence.js';
// Calendar dates, not elapsed training sessions, govern the alternate-day cadence.
// This is a review, never a prescription, clearance, or mutation of the native plan.
const DAY = 86400000;
export const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
export const offset = (date, anchor) => (Date.parse(date) - Date.parse(anchor)) / DAY;
const plus = (date, days) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
const routineIds = workout => Array.isArray(workout.routineIds) ? workout.routineIds : [workout.routineId];

export function reviewRehabStage(state, config, { recovery, conflicts = [], holdProgressionForActivity = false, clinicalHold = false } = {}) {
  const { stages, stage, startsOn, cyclingStartsOn, alternateStartsOn, day, now, review, excludedWorkoutIds = [] } = config;
  if (![startsOn, cyclingStartsOn, day].every(validDate) || day < startsOn ||
    !Number.isSafeInteger(stage) || stage < 1 || !Array.isArray(stages) || !stages[stage - 1] ||
    !Number.isFinite(now) || !Array.isArray(excludedWorkoutIds)) throw new Error('Invalid rehabilitation schedule');
  const current = stages[stage - 1];
  if (current.alternateId && (!validDate(alternateStartsOn) ||
    ![0, 1].includes(offset(alternateStartsOn, startsOn)))) throw new Error('Confirm the alternate-day block start date');
  const ids = stages.flatMap(s => [s.dailyId, ...(s.alternateId ? [s.alternateId] : [])]);
  const byId = new Map((state.routines || []).map(r => [r.id, r]));
  if (new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string' ||
    !byId.get(id)?.ex?.length || byId.get(id).prog !== 'off' ||
    byId.get(id).ex.some(ex => ex.prog && ex.prog !== 'off'))) throw new Error('Stage routines must exist, be distinct and have progression off');
  const datePlan = date => ({
    date,
    routineIds: [current.dailyId, ...(current.alternateId && offset(date, alternateStartsOn) >= 0 &&
      offset(date, alternateStartsOn) % 2 === 0 ? [current.alternateId] : [])],
    cycling: offset(date, cyclingStartsOn) >= 0 && offset(date, cyclingStartsOn) % 2 === 0,
  });
  const days = Array.from({ length: 14 }, (_, i) => datePlan(plus(day, i)));
  const excluded = new Set(excludedWorkoutIds);
  const finished = (state.workouts || []).filter(w => eligibleEvidence(w) && !excluded.has(w.id) && !w.reported &&
    Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start && w.end <= now);
  // A finished session is evidence of logging, not that the prescription was tolerated.
  const hasSession = (date, id) => finished.some(w => w.d === date && routineIds(w).includes(id)
    && byId.get(id).ex.every(ex => (w.entries || []).some(entry => entry.id === ex.id
      && (entry.rid == null || entry.rid === id) && entry.sets?.some(measuredWork))));
  const week = Array.from({ length: 7 }, (_, i) => plus(day, i - 7));
  const missing = week.filter(date => date < startsOn || datePlan(date).routineIds.some(id => !hasSession(date, id)));
  const blockers = [];
  if (offset(day, startsOn) < 7) blockers.push('week-not-elapsed');
  if (missing.length) blockers.push('missing-session-evidence');
  if (review?.day !== day || review?.tolerated !== true) blockers.push('tolerance-not-confirmed');
  if (review?.dosesConfirmed !== true) blockers.push('doses-not-confirmed');
  // No invented pain threshold; a recent explicit observation plus the owner's review is
  // necessary, never sufficient for medical clearance. An explicit swelling increase blocks.
  if (!recovery?.observation || !Number.isFinite(recovery.at) || recovery.at > now ||
    now - recovery.at >= DAY || recovery.observation.pain == null ||
    !['less', 'same'].includes(recovery.observation.swelling) || recovery.status === 'conflict')
    blockers.push('recovery-needs-review');
  if (conflicts.length || holdProgressionForActivity || clinicalHold) blockers.push('existing-coach-hold');
  const nextStage = stages[stage] ? stage + 1 : null;
  if (!nextStage) blockers.push('no-configured-next-stage');
  return { stage, days, missing, excludedWorkoutIds: [...excluded], nextStage,
    status: blockers.length ? 'hold' : 'ready-for-stage-review', blockers,
    medicalClearance: false, applied: false };
}
