import { t } from '../lib/i18n.js'

export function CalendarWorkStatus({ programme }) {
  if (!programme?.stage) return null
  const unscheduled = programme.stage.blocks.filter(block => !block.cadence || !block.anchor)
  return <div className="sb-note small" role="status">
    <strong>{programme.stage.label} · {programme.day}</strong>
    {programme.reviewOn && <p>{t('Review on {0}', programme.reviewOn)}</p>}
    <ul>{programme.occurrences.map(occurrence => <li key={occurrence.id}>
      {occurrence.block.label} · {({ due: t('Due'), held: t('Held'), completed: t('Completed'), deferred: t('Deferred'), partial: t('Partial'), missed: t('Missed') })[occurrence.status] || occurrence.status}
      {occurrence.block.asTolerated ? ' (' + t('As tolerated') + ')' : occurrence.block.dose === null && t(' (dose unconfirmed)')}
      {occurrence.reason === 'exercise-approval-unconfirmed' && t(' (exercise approval unconfirmed)')}
      {occurrence.reason === 'prior-approval-unknown' && t(' (inherited clinical approval unconfirmed)')}
      {occurrence.reason === 'prior-approval-expired' && t(' (inherited clinical approval expired)')}
      {occurrence.reason === 'stage-authority-unconfirmed' && ' (' + t('Stage review held') + ')'}
      {occurrence.reason === 'unresolved-block-link' && ' (' + t('Unresolved routine link') + ')'}
      {occurrence.reason === 'invalid-block-link' && t(' (review linked routine)')}
      {occurrence.reason === 'prior-revision-actual' && t(' (earlier revision recorded today; review before repeating)')}
      {['dose-exceeded', 'dose-outside-prescription'].includes(occurrence.reason) && t(' (recorded work needs dose review)')}
      {occurrence.reason === 'attribution-conflict' && t(' (review conflicting workout attribution)')}
      {occurrence.reason === 'clinical-restriction' && t(' (review clinical restrictions)')}
      {occurrence.reportedStatus && t(' · Reported {0}', ({ complete: t('Completed'), partial: t('Partial'), conflict: t('Conflicting reports') })[occurrence.reportedStatus] || occurrence.reportedStatus)}
      {occurrence.exercises?.length > 0 && t(' · {0}/{1} work sets', occurrence.exercises.reduce((sum, ex) => sum + ex.completedRows, 0), occurrence.exercises.reduce((sum, ex) => sum + ex.minimum, 0))}
      {occurrence.block.sport && occurrence.actualMinutes > 0 && t(' · {0} min recorded', occurrence.actualMinutes)}
      {occurrence.planned && t(' · Planned')}
    </li>)}{unscheduled.map(block => <li key={block.id}>{block.label} · {t('Clinical programme needs review.')}</li>)}</ul>
    {!programme.occurrences.length && !unscheduled.length && <p>{t('No prescribed block due today.')}</p>}
  </div>
}
