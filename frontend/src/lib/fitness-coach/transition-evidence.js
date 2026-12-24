// Only compare the qualifying actual fields and correction lineage, never unrelated history.
export function evidenceFingerprint(record) {
  if (!record) return null
  return JSON.stringify([record.evidence, record.corrections, record.correctionConflict, record.calendarAttributionConflict,
    record.entries?.map(entry => [entry.id, entry.target?.calendarOccurrence, entry.sets,
      ...(entry.target?.repHold || entry.target?.side ? [{ repHold: entry.target.repHold, side: entry.target.side }] : [])]),
    record.at, record.start, record.end, record.min, record.sport])
}

export function satisfactoryRecovery(observation, prescription) {
  const stage = prescription?.programme?.stages.find(item => item.id === prescription.programme.activeStage)
  const directResponses = prescription?.programme?.directApproval === true ? (stage?.blocks || [])
    .filter(block => block.approvedExactDose === true)
    .flatMap(block => (block.dose?.exercises || []).map(ex => ex.response).filter(Boolean)) : []
  const thresholds = [...Object.values(prescription?.priorLimits || {}).map(limits => limits.response), ...directResponses]
    .map(response => response?.minPain).filter(Number.isFinite)
  return Number.isInteger(observation?.pain) && observation.pain >= 0 && observation.pain <= 10
    && !directResponses.some(response => (response.minPain == null || observation.pain >= response.minPain)
      && (response.swelling == null || observation.swelling === response.swelling))
    && (observation.pain === 0 || thresholds.length > 0 && thresholds.every(threshold => observation.pain < threshold))
    && ['same', 'less'].includes(observation.swelling)
}
