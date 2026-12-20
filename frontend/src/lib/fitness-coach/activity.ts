import { activitiesOf, activityEndedAt, ACTIVITY_EFFORTS, SPORTS } from '../activities.js'
import { combineCredit } from './metrics.js'

type Activity = {
  sport: string
  d: string
  at?: number
  end?: number
  min: number | null
  km?: number
  effort?: string
}

type ActivityRule = {
  sports: string[]
  minMinutes: number
  minEffort?: string
}

type Goal = {
  stimulus?: string
  windowDays: number
  metric?: string
  qualifyingMetric?: string
  qualifyingDose?: number
  activity?: ActivityRule
}

const DAY = 86400e3

export function activityContext(state: { activityRecovery?: boolean }, now: number) {
  const completed: { activity: Activity; end: number }[] = []
  for (const activity of activitiesOf(state, { qualified: true }) as Activity[]) {
    const end = activityEndedAt(activity, now)
    if (end <= now) completed.push({ activity, end })
  }
  // A possible duplicate cannot earn numerical credit twice. An explicit hard
  // effort report still calls for caution while its source identity is reviewed.
  const observations = activitiesOf(state, { qualified: true, includeUnresolved: true }) as Activity[]
  const holdProgression = state.activityRecovery !== false && observations.some(activity => {
    const end = activityEndedAt(activity, now)
    return end <= now && end > now - DAY && (activity.effort === 'hard' || (activity.effort !== 'easy' && (
      activity.sport === 'work' || (activity.min == null && !['walk', 'yoga'].includes(activity.sport))
    )))
  })
  return { completed, holdProgression }
}

function measure(activity: Activity, metric: string) {
  switch (metric) {
    case 'sessions': return 1
    case 'duration': case 'bestDuration': return (activity.min ?? 0) * 60
    case 'distance': case 'bestDistance': return (activity.km ?? 0) * 1000
    default: return 0
  }
}

export function activityCredit({ completed }: ReturnType<typeof activityContext>, goal: Goal, now: number) {
  const rule = goal.activity
  if (!rule || !['conditioning', 'skill'].includes(goal.stimulus ?? '')
    || !Array.isArray(rule.sports) || !rule.sports.length
    || !rule.sports.every(sport => SPORTS.includes(sport) && sport !== 'work' && sport !== 'other')
    || !Number.isFinite(rule.minMinutes) || rule.minMinutes <= 0
    || (rule.minEffort != null && !ACTIVITY_EFFORTS.includes(rule.minEffort))) return 0
  const metric = goal.metric ?? 'sessions'
  let credit = 0
  for (const { activity, end } of completed) {
    if (end < now - goal.windowDays * DAY || !rule.sports.includes(activity.sport)
      || (activity.min ?? 0) < rule.minMinutes) continue
    if (rule.minEffort && ACTIVITY_EFFORTS.indexOf(activity.effort ?? '') < ACTIVITY_EFFORTS.indexOf(rule.minEffort)) continue
    if (goal.qualifyingDose != null && measure(activity, goal.qualifyingMetric ?? metric) < goal.qualifyingDose) continue
    credit = combineCredit(metric, credit, measure(activity, metric))
  }
  return credit
}
