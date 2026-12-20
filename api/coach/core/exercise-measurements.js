// Canonical units do not follow the profile weight setting.
export const measurementFields = ['jumpHeightCm', 'rangeOfMotionDeg']
export const measurementMetric = { bestJumpHeight: 'jumpHeightCm', bestRangeOfMotion: 'rangeOfMotionDeg' }

export function validMeasurement(field, value) {
  return measurementFields.includes(field) && Number.isFinite(value)
    && value >= 0 && value <= (field === 'jumpHeightCm' ? 300 : 360)
}

export const validMovementQuality = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 500;

export function measurementAllowsProgression(row, limits) {
  const phase = typeof row.phase === 'string' ? row.phase.trim().toLowerCase() : '';
  if (limits.measurement == null || (phase ? ['warmup', 'warm-up', 'warm_up'].includes(phase) : row.warmup === true)) return true;
  if (row.sides != null) return ['L', 'R'].every(side => row.sides[side]?.done === true
    && measurementAllowsProgression(row.sides[side], limits));
  const field = limits.measurement
  return validMeasurement(field, limits.progressionMinimum)
    && validMeasurement(field, row[field]) && row[field] >= limits.progressionMinimum
}
