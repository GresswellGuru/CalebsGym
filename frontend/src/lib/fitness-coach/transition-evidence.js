// Only compare the qualifying actual fields and correction lineage, never unrelated history.
export function evidenceFingerprint(record) {
  if (!record) return null
  return JSON.stringify([record.evidence, record.corrections, record.correctionConflict, record.calendarAttributionConflict,
    record.entries?.map(entry => [entry.id, entry.target?.calendarOccurrence, entry.sets]),
    record.at, record.start, record.end, record.min, record.sport])
}

export function satisfactoryRecovery(observation, prescription) {
  const thresholds = Object.values(prescription?.priorLimits || {}).map(limits => limits.response?.minPain).filter(Number.isFinite)
  return Number.isInteger(observation?.pain) && observation.pain >= 0 && observation.pain <= 10
    && (observation.pain === 0 || thresholds.length > 0 && thresholds.every(threshold => observation.pain < threshold))
    && ['same', 'less'].includes(observation.swelling)
}
