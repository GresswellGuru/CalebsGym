import { validQualitativeGoal } from './qualitative-goals.js';
import { createRoutine, updateRoutine } from '../../../frontend/src/lib/routine-write.ts';
import { createCustomExercise } from '../../../frontend/src/lib/log-workout.ts';
import { registerCustom } from '../../../frontend/src/lib/exercises.ts';
import { readCoachProfile, recordCoachEvent } from './fitness-profile.js';
import { currentLimits } from '../../../frontend/src/lib/fitness-coach/plan.js';
import { withinRowBounds } from '../../../frontend/src/lib/fitness-coach/rehab.js';
import { SPORTS, ACTIVITY_EFFORTS } from './manual-activity.js';
import { MUSCLES } from '../../../frontend/src/lib/muscles.ts';
import { metricNames } from '../../../frontend/src/lib/fitness-coach/metrics.js';
import { canonical } from './fitness-events.js';

const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const reject = (error, status = 400) => ({ status, body: { code: status === 409 ? 'restriction-conflict' : 'invalid-input', error } });
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const allowed = (value, keys) => object(value) && Object.keys(value).every(key => keys.includes(key));
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

export function directEdit(next, body, { now, provenance, id }) {
  const { goals, personalGoals, prescription, conflicts } = readCoachProfile(next, now);
  if (conflicts.includes('prescription') || conflicts.includes('goals') || conflicts.includes('personalGoals'))
    return reject('Resolve competing clinical or goal records first.', 409);
  const protectedId = exerciseId => (prescription?.priorLimits ?? prescription?.exercises)?.[exerciseId]?.rehab !== undefined
    || prescription?.programme?.stages?.some(stage => stage.blocks.some(block =>
      block.dose?.exercises?.some(ex => ex.id === exerciseId)
      || next.routines?.find(routine => routine.id === block.routineId)?.ex?.some(ex => ex.id === exerciseId)));
  const protectedGoal = goal => goal?.exerciseIds?.some(protectedId) || goal?.clinicianControlled || goal?.stimulus === 'rehab';
  if (body.action === 'save-goal') {
    const numeric = goals || [];
    const qualitative = personalGoals || [];
    const prior = [...numeric, ...qualitative];
    const before = body.index === undefined ? null : prior[body.index];
    if (body.index !== undefined && (!Number.isInteger(body.index) || !before)) return reject('Unknown goal index.');
    if (protectedGoal(before)) return reject('Clinician-controlled goal requires clinical review.', 409);
    if (!allowed(body.goal, ['label', 'metric', 'exerciseIds', 'muscles', 'windowDays', 'priority', 'minimum', 'ideal', 'stimulus', 'activity', 'qualifyingMetric', 'qualifyingDose', 'assessments']))
      return reject('Invalid personal goal fields.');
    const goal = { ...before, ...body.goal };
    if (!text(goal.label, 500) || protectedGoal(goal)) return reject('Invalid or protected goal.', 409);
    if (goal.metric === 'qualitative') {
      if (!validQualitativeGoal(goal)
        || !(goal.exerciseIds || []).every(ex => Object.hasOwn(prescription?.exercises || {}, ex))
        || !(goal.muscles || []).every(m => MUSCLES.includes(m))
        || (goal.assessments || []).some(item => (item.date ?? item.to ?? '') > new Date(now + 14 * 3600000).toISOString().slice(0, 10)))
        return reject('Supply a qualitative goal, approved opportunities and factual assessments without numeric targets.');
    } else if (goal.assessments != null || !metricNames.includes(goal.metric ?? 'sessions') || !Array.isArray(goal.exerciseIds)
      || !goal.exerciseIds.every(ex => typeof ex === 'string' && Object.hasOwn(prescription?.exercises || {}, ex))
      || !Array.isArray(goal.muscles) || !goal.muscles.every(m => MUSCLES.includes(m))
      || ![goal.windowDays, goal.priority, goal.ideal].every(n => Number.isFinite(n) && n > 0 && n <= 1e9)
      || (goal.qualifyingMetric != null && !metricNames.includes(goal.qualifyingMetric))
      || (goal.qualifyingDose != null && !(Number.isFinite(goal.qualifyingDose) && goal.qualifyingDose > 0))
      || (goal.activity != null && (!allowed(goal.activity, ['sports', 'minMinutes', 'minEffort'])
        || !['conditioning', 'skill'].includes(goal.stimulus) || !Array.isArray(goal.activity.sports)
        || !goal.activity.sports.length || !goal.activity.sports.every(s => SPORTS.includes(s) && !['work', 'other'].includes(s))
        || !(Number.isFinite(goal.activity.minMinutes) && goal.activity.minMinutes > 0)
        || (goal.activity.minEffort != null && !ACTIVITY_EFFORTS.includes(goal.activity.minEffort))))
      || !Number.isFinite(goal.minimum ?? 0) || (goal.minimum ?? 0) < 0 || (goal.minimum ?? 0) > goal.ideal)
      return reject('Supply valid targets and approved exercise IDs.');
    const isQualitative = goal.metric === 'qualitative';
    if (before && (before.metric === 'qualitative') !== isQualitative) return reject('Changing goal metric type requires creating a separate goal.');
    const index = body.index ?? (isQualitative ? prior.length : numeric.length);
    if (prior.some((g, i) => i !== index && g.label?.trim().toLowerCase() === goal.label.trim().toLowerCase()))
      return reject('A goal with that label already exists.', 409);
    const updated = [...(isQualitative ? qualitative : numeric)];
    updated[isQualitative ? index - numeric.length : index] = goal;
    recordCoachEvent(next, { kind: isQualitative ? 'personalGoals' : 'goals', id, at: now, value: updated, provenance });
    return { record: goal, index };
  }
  registerCustom(next.customEx || []);
  try {
    if (body.action === 'save-exercise') {
      if (!allowed(body.exercise, ['name', 'body_part', 'equipment', 'description', 'primary_muscles', 'secondary_muscles']) || !text(body.exercise.name, 80))
        return reject('Invalid custom exercise.');
      const result = createCustomExercise(next, body.exercise);
      return result.problems ? reject(JSON.stringify(result.problems)) : { record: result.exercise };
    }
    if (!allowed(body.routine, ['name', 'folder', 'note', 'exercises', 'add_exercises', 'policy', 'unit', 'speed_unit']))
      return reject('Invalid routine fields.');
    const before = body.routineId === undefined ? null : next.routines?.find(r => r.id === body.routineId);
    if (body.routineId !== undefined && !before) return reject('Unknown routine.');
    const input = body.routine;
    if (['exercises', 'add_exercises'].some(key => input[key] !== undefined && (!Array.isArray(input[key]) || !input[key].every(object)))) return reject('Invalid routine exercises.');
    if ([...(input.exercises || []), ...(input.add_exercises || [])].some(ex => ex.create_custom))
      return reject('Create custom exercises separately.');
    const result = before ? updateRoutine(next, before.id, input) : createRoutine(next, input, { id });
    if (result.problems) return reject(JSON.stringify(result.problems));
    const after = result.routine;
    // Personal routine metadata can change independently of the clinician prescription.
    // An existing clinical dose or its progression cannot be changed through this grant.
    if (prescription && (!same(before?.ex, after.ex) || before?.prog !== after.prog)) {
      const oldClinical = (before?.ex || []).filter(ex => protectedId(ex.id));
      const newClinical = after.ex.filter(ex => protectedId(ex.id));
      if (!same(oldClinical, newClinical) || (oldClinical.length && before?.prog !== after.prog))
        return reject('Routine changes prescribed rehabilitation. Review with your clinician.', 409);
      const changed = after.ex.filter(ex => before?.prog !== after.prog || !(before?.ex || []).some(old => same(old, ex)));
      const limits = currentLimits(next, now).exercises;
      if (changed.some(ex => {
        const bound = limits[ex.id];
        const mode = ex.mode || 'reps';
        const row = { r: ex.reps, sec: ex.sec, min: ex.min, speed: ex.speed, incline: ex.incline, m: ex.m, w: ex.weight };
        return !bound || !Number.isInteger(ex.sets) || after.ex.filter(slot => slot.id === ex.id).reduce((sum, slot) => sum + slot.sets, 0) > bound.maxRows
          || ex.sets < (bound.minWorkRows || 1) || ex.side || ex.warmup !== 'none'
          || (ex.prog || after.prog) !== 'off' || !Number.isFinite(ex.weight)
          || ex.weight < 0 || ex.repHold !== bound.repHold
          || !withinRowBounds(row, bound, next.unit, { ...ex, mode });
      })) return reject('Routine dose or progression needs clinical review before saving.', 409);
    }
    return { record: after };
  } finally { registerCustom([]); }
}
