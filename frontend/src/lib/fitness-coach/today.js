import { currentLimits, goalProgress, planFromProfile } from './plan.js'
import { reviewProgramme } from './programme-review.js'

// Both clients calculate the same daily view from the state they actually hold.
// Sync freshness is supplied separately by the caller, never inferred from recovery.
export function todaySnapshot(state, { now, day, minutes, unavailable = [] }) {
  const profile = currentLimits(state, now, state.active)
  const workout = planFromProfile(state, { now, day, minutes, unavailable })
  return {
    day, minutes, unavailable,
    workout,
    goals: goalProgress(state, [...(profile.goals || []), ...(profile.personalGoals || [])], profile.prescription, now),
    recovery: profile.recovery,
    prescription: profile.prescription,
    conflicts: profile.conflicts,
    programme: state.active ? profile.programme : workout.programme || profile.programme,
    programmeReview: reviewProgramme(state, now),
    transition: profile.prescription?.transition ?? null,
    active: Boolean(state.active),
    rationale: workout.reason || (!workout.entries.length ? 'no-eligible-workout' : (workout.rehab?.some(dose => dose.planned) || workout.programme?.occurrences.some(dose => dose.planned)) ? 'due-prescribed-work' : 'outstanding-goal-coverage'),
  }
}
