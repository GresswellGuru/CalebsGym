import { SPORTS } from './manual-activity.js';

const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

export function validQualitativeGoal(goal) {
  if (!text(goal.label, 500) || Object.keys(goal).some(key =>
    !['label', 'metric', 'exerciseIds', 'muscles', 'priority', 'stimulus', 'activity', 'assessments'].includes(key))) return false;
  if (goal.exerciseIds != null && (!Array.isArray(goal.exerciseIds) || !goal.exerciseIds.every(id => text(id, 128)))) return false;
  if (goal.muscles != null && (!Array.isArray(goal.muscles) || !goal.muscles.every(muscle => text(muscle, 128)))) return false;
  if (goal.priority != null && (!Number.isFinite(goal.priority) || goal.priority <= 0 || goal.priority > 1e9)) return false;
  if (goal.stimulus != null && !text(goal.stimulus, 128)) return false;
  if (goal.activity != null && (Object.keys(goal.activity).some(key => key !== 'sports')
    || !Array.isArray(goal.activity.sports) || !goal.activity.sports.length
    || !goal.activity.sports.every(sport => SPORTS.includes(sport)))) return false;
  return goal.assessments == null || (Array.isArray(goal.assessments) && goal.assessments.length <= 50
    && goal.assessments.every(item => item && text(item.text, 500)
      && Object.keys(item).every(key => ['text', 'certainty', 'date', 'from', 'to'].includes(key))
      && ['reported', 'uncertain'].includes(item.certainty)
      && (item.date == null || day(item.date))
      && (item.from == null && item.to == null || (item.date == null && day(item.from) && day(item.to) && item.from <= item.to))));
}
