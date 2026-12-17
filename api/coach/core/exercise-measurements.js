// Canonical units do not follow the profile weight setting.
export const measurementFields = ['jumpHeightCm', 'rangeOfMotionDeg']
export const measurementMetric = { bestJumpHeight: 'jumpHeightCm', bestRangeOfMotion: 'rangeOfMotionDeg' }

export function validMeasurement(field, value) {
  return measurementFields.includes(field) && Number.isFinite(value)
    && value >= 0 && value <= (field === 'jumpHeightCm' ? 300 : 360)
}

export function measurementAllowsProgression(row, limits) {
  if (limits.measurement == null || row.phase === 'warmup' || row.warmup === true) return true
  const field = limits.measurement
  return validMeasurement(field, limits.progressionMinimum)
    && validMeasurement(field, row[field]) && row[field] >= limits.progressionMinimum
}
