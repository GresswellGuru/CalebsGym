// Only compare the qualifying actual fields and correction lineage, never unrelated history.
export function evidenceFingerprint(record) {
  if (!record) return null
  return JSON.stringify([record.evidence, record.corrections, record.correctionConflict, record.calendarAttributionConflict,
    record.entries?.map(entry => [entry.id, entry.target?.calendarOccurrence, entry.sets]),
    record.at, record.start, record.end, record.min, record.sport])
}
