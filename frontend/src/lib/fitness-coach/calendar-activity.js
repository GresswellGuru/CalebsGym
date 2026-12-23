import { activityGroups, qualifiedActivityGroups } from '../../../../api/coach/core/manual-activity.js'
import { eligibleEvidence } from '../../../../api/coach/core/evidence.js'
import { calendarValidityEnd, historicalReports, readCoachProfile } from '../../../../api/coach/core/fitness-profile.js'
import { mergeFitnessEvents } from '../../../../api/coach/core/fitness-events.js'
import { programmeDayBoundary } from '../../../../api/coach/core/rehab-programme.js'
import { occurrenceLink, sameOccurrence } from './calendar-rehab.js'
import { currentLimits } from './plan.js'

export function calendarActivityCandidates(state, occurrence, now) {
  if (occurrence?.block?.sport !== 'cycling' || !occurrence.block.dose || occurrence.status === 'completed') return []
  const revision = (state.fitnessCoachEvents || []).find(event => event.kind === 'prescription' && event.id === occurrence.revisionId)
  const zone = revision?.value?.programme?.timeZone
  if (!zone || revision.value.programme.hold) return []
  const opensAt = Math.max(revision.at, programmeDayBoundary(zone, occurrence.day))
  const tomorrow = new Date(Date.parse(occurrence.day) + 86400000).toISOString().slice(0, 10)
  const expiry = calendarValidityEnd(revision.value, true)
  if (expiry === null) return []
  const closesAt = Math.min(expiry, programmeDayBoundary(zone, tomorrow), now)
  const known = historicalReports(state).filter(report => report.kind === 'calendar-attribution' && report.record === 'activity')
  return qualifiedActivityGroups(activityGroups(state.activities)).filter(group => !known.some(report => group.some(item => item.id === report.recordId))).map(group => group[0]).filter(activity => {
    const raw = state.activities[activity.id]
    const end = activity.end ?? (activity.at + activity.min * 60000)
    return eligibleEvidence(raw) && !raw.duplicateOf && activity.sport === 'ride' && Number.isFinite(activity.at)
      && Number.isFinite(activity.min) && activity.min > 0 && activity.at >= opensAt && end <= closesAt

  })
}

// An explicit owner action against the displayed occurrence. This is an append-only
// attribution, preserving measured activity provenance and normal offline sync.
export function attributeCalendarActivity(state, link, recordId, { actor, now }) {
  const profile = readCoachProfile(state, now)
  if (profile.conflicts.includes('prescription')) return false
  const occurrence = currentLimits(state, now).programme?.occurrences.find(item => sameOccurrence(item, link))
  if (!occurrence || !actor || !calendarActivityCandidates(state, occurrence, now).some(activity => activity.id === recordId)) return false
  const epoch = Number(state.resetAt) || 0
  const id = 'calendar-activity:' + occurrence.id + ':' + recordId
  state.fitnessCoachEvents = mergeFitnessEvents(epoch, state.fitnessCoachEvents, [{
    id, kind: 'hqHistorical', at: now, epoch, provenance: { via: 'owner-calendar-review', actor },
    value: { kind: 'calendar-attribution', occurrence: occurrenceLink(occurrence), record: 'activity', recordId, recordedAt: now },
  }])
  return true
}
