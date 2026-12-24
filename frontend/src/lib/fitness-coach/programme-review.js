import { satisfactoryRecovery } from './transition-evidence.js'
import { currentLimits } from './plan.js'
import { activityContext } from './activity.ts'
import { mergeFitnessEvents } from '../../../../api/coach/core/fitness-events.js'
import { calendarValidityEnd, validityEnd, readCoachProfile, coachRevisionAt, historicalReports } from '../../../../api/coach/core/fitness-profile.js'
import { calendarProgramme, programmeDayBoundary } from '../../../../api/coach/core/rehab-programme.js'
import { calendarProgress, approvedDoseLimits } from './calendar-rehab.js'

export function reviewProgramme(state, now) {
  const profile = readCoachProfile(state, now)
  const currentRecovery = currentLimits(state, now).recovery
  const value = profile.prescription?.programme
  if (!profile.programme) return null
  const blockers = []
  const occurrences = []
  const observations = []
  const tolerance = []
  const rule = value?.transitionRule
  const next = value?.stages.find(stage => stage.id === rule?.toStage)
  if (!value || profile.conflicts.length) blockers.push('clinical-conflict')
  if (!rule || rule.fromStage !== value?.activeStage) blockers.push('no-transition-rule')
  else {
    const day = profile.programme.day
    const start = new Date(Date.parse(day) - rule.periodDays * 86400000).toISOString().slice(0, 10)
    const from = programmeDayBoundary(value.timeZone, start)
    const until = programmeDayBoundary(value.timeZone, day)
    const revision = coachRevisionAt(state, 'prescription', now)
    const expiry = validityEnd(profile.prescription.validUntil, profile.prescription.openEnded)
    const nextExpiry = calendarValidityEnd(profile.prescription)
    if (!value.effectiveOn || start < value.effectiveOn || revision?.at > from) blockers.push('period-not-elapsed')
    if (rule.periodDays > 366) blockers.push('unsupported-review-period')
    else for (let i = 0; i < rule.periodDays; i++) {
      const date = new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10)
      const end = programmeDayBoundary(value.timeZone, new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10)) - 1
      const programme = calendarProgramme(value, revision?.id, end, expiry, state)
      occurrences.push(...calendarProgress(state, { ...profile, programme }, end, null,
        { historical: true, evidenceNow: now, closed: true }).programme.occurrences)
    }
    if (!occurrences.length || occurrences.some(item => item.status !== 'completed' || (item.block.sport && item.actualMinutes !== item.block.dose?.minutes))) blockers.push('incomplete-prescribed-work')
    const events = (state.fitnessCoachEvents || []).filter(event => event.kind === 'checkIn' && event.epoch === (Number(state.resetAt) || 0) && event.at >= from && event.at < until)
    observations.push(...events.map(event => ({ id: event.id, at: event.at, ...event.value })))
    const satisfactory = observation => satisfactoryRecovery(observation, profile.prescription)
    const uniqueTimes = new Set(observations.map(item => item.at))
    if (uniqueTimes.size < rule.minimumRecoveryObservations || uniqueTimes.size !== observations.length || observations.some(item => !satisfactory(item))) blockers.push('inadequate-recovery-observations')
    const subsequent = (state.fitnessCoachEvents || []).filter(event => event.kind === 'checkIn'
      && event.epoch === (Number(state.resetAt) || 0) && event.at >= until && event.at <= now)
    if (currentRecovery.status !== 'fresh' || !satisfactory(currentRecovery.observation || {}) || subsequent.some(event => !satisfactory(event.value || {}))) blockers.push('recovery-needs-review')
    const reports = historicalReports(state).filter(report => report.kind === 'tolerance' && report.revisionId === revision?.id && report.from === start && report.to === new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10))
    tolerance.push(...reports)
    if (rule.requiredToleranceSports.some(sport => !reports.some(report => report.sport === sport && report.tolerated === true) || reports.some(report => report.sport === sport && report.tolerated !== true))) blockers.push('tolerance-not-confirmed')
    if (!next || nextExpiry === null || now >= nextExpiry || next.blocks.some(block => !block.anchor || !block.cadence || !block.dose || block.dose.exercises?.some(ex => !approvedDoseLimits(ex, block, profile.prescription)))) blockers.push('next-prescription-unconfirmed')
    if (profile.programme.status !== 'active') blockers.push('programme-held')
    if (activityContext(state, now).holdProgression) blockers.push('recent-activity-hold')
  }
  return { status: blockers.length ? 'hold' : 'ready-for-stage-review', blockers, revisionId: profile.programme.revisionId,
    reviewStartsOn: rule && profile.programme.day ? new Date(Date.parse(profile.programme.day) - rule.periodDays * 86400000).toISOString().slice(0, 10) : null,
    stage: value?.activeStage, nextStage: next?.id ?? null, ruleId: rule?.id ?? null, authorised: rule?.authorised === true,
    occurrences, observations, tolerance, medicalClearance: false, applied: false }
}

export function toleranceReport(state, report, now) {
  const review = reviewProgramme(state, now)
  const profile = readCoachProfile(state, now)
  const rule = profile.prescription?.programme?.transitionRule
  if (!review || !rule || report.revisionId !== review.revisionId || !rule.requiredToleranceSports.includes(report.sport)
    || ![true, false, null].includes(report.tolerated)) return null
  const day = profile.programme.day
  const from = new Date(Date.parse(day) - rule.periodDays * 86400000).toISOString().slice(0, 10)
  const to = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10)
  if (report.from !== from || report.to !== to) return null
  return { kind: 'tolerance', revisionId: report.revisionId, sport: report.sport, from, to, tolerated: report.tolerated }
}

export function recordTolerance(state, report, { id, actor, now }) {
  const value = toleranceReport(state, report, now)
  if (!value || typeof id !== 'string' || !id) return false
  const epoch = Number(state.resetAt) || 0
  if ((state.fitnessCoachEvents || []).some(event => event.id === id)) return false
  state.fitnessCoachEvents = mergeFitnessEvents(epoch, state.fitnessCoachEvents, [{ kind: 'hqHistorical',
    id, at: now, epoch, value: { ...value, recordedAt: now }, provenance: { actor, via: 'native' } }])
  return true
}
