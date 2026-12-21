export function CalendarWorkStatus({ programme }) {
  if (!programme?.stage) return null
  return <div className="sb-note small" role="status">
    <strong>{programme.stage.label} · {programme.day}</strong>
    <ul>{programme.occurrences.map(occurrence => <li key={occurrence.id}>
      {occurrence.block.label} · {occurrence.status}
      {occurrence.block.dose === null && ' (dose unconfirmed)'}
      {occurrence.reason === 'invalid-block-link' && ' (review linked routine)'}
      {occurrence.reason === 'prior-revision-actual' && ' (earlier revision recorded today; review before repeating)'}
      {['dose-exceeded', 'dose-outside-prescription'].includes(occurrence.reason) && ' (recorded work needs dose review)'}
      {occurrence.reason === 'attribution-conflict' && ' (review conflicting workout attribution)'}
      {occurrence.reason === 'clinical-restriction' && ' (review clinical restrictions)'}
      {occurrence.reportedStatus && ` · Reported ${occurrence.reportedStatus}`}
      {occurrence.exercises?.length > 0 && ` · ${occurrence.exercises.reduce((sum, ex) => sum + ex.completedRows, 0)}/${occurrence.exercises.reduce((sum, ex) => sum + ex.minimum, 0)} work sets`}
      {occurrence.block.sport && occurrence.actualMinutes > 0 && ` · ${occurrence.actualMinutes} min recorded`}
      {occurrence.planned && ' · Planned'}
    </li>)}</ul>
    {!programme.occurrences.length && <p>No prescribed block due today.</p>}
  </div>
}
