import { eligibleEvidence } from '../../../../api/coach/core/evidence.js'
import { gymSplitView } from '../gym-split.js'
import { dbLoadFor } from '../dumbbells.ts'
import { isWarmupRow } from '../workout-model.ts'
import { measurementAllowsProgression } from './measurements.js'
import { withinRowBounds } from './rehab.js'

const fields = { distance: 'm', duration: 'min', speed: 'speed' }
const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-6

// Distance and cardio have no native automatic progression policy. A clinician
// can explicitly authorise one dimension to increase by a fixed canonical step.
// Every other dimension must remain comparable and every completed row safe.
export function modeProgression(state, cfg, limits, now) {
  const policy = limits.progression
  if (!policy || Object.keys(policy).some(key => !['metric', 'increment'].includes(key))
    || !Number.isFinite(policy.increment) || policy.increment <= 0
    || (cfg.mode === 'distance' ? policy.metric !== 'distance'
      : cfg.mode !== 'cardio' || !['duration', 'speed'].includes(policy.metric))) return null
  if (cfg.mode === 'cardio' && (!Number.isFinite(limits.min) || limits.min <= 0
    || !Number.isFinite(limits.speed) || limits.speed < 0)) return null
  const field = fields[policy.metric]
  const scale = field === 'min' ? 60 : 1
  let cap = field === 'm' ? limits.maxMetres : field === 'min' ? limits.maxSeconds / 60 : limits.maxSpeed
  if (cfg.mode === 'cardio' && Number.isFinite(limits.maxMetres)) {
    const fixed = field === 'min' ? cfg.speed : cfg.min
    if (fixed > 0) cap = Math.min(cap, limits.maxMetres * 60 / (fixed * 1000))
  }
  if (!Number.isFinite(limits[field]) || limits[field] <= 0 || !Number.isFinite(cap) || limits[field] > cap) return null
  const fixedFields = cfg.mode === 'distance' ? ['weight'] : ['min', 'speed', 'incline', 'level'].filter(key => key !== field)
  const compatible = target => target?.mode === cfg.mode && target.coachProgression?.metric === policy.metric
    && target.coachProgression?.increment === policy.increment
    && target.coachProgressionBaseline === limits[field]
    && target.coachProgressionMinRows === (limits.minWorkRows ?? 1)
    && target.sets === cfg.sets && target.sets >= (limits.minWorkRows ?? 1) && target.sets <= limits.maxRows
    && fixedFields.every(key => near(target[key] ?? 0, cfg[key] ?? 0))
    && (cfg.mode !== 'distance' || (target.dbLoad ?? 'as') === dbLoadFor(state, cfg))
    && Number.isFinite(target[field]) && target[field] > 0 && target[field] <= cap
  const workouts = (gymSplitView(state, cfg.id).workouts || []).filter(workout => eligibleEvidence(workout) && !workout.excludeFromProgression
    && !workout.reported && Number.isFinite(workout.end) && workout.end <= now).slice().sort((a, b) => b.end - a.end || String(a.id).localeCompare(String(b.id)))
  const last = workouts.flatMap(workout => (workout.entries || []).filter(entry => entry.id === cfg.id && !entry.noProg)).find(entry => compatible(entry.target))
  if (!last) return { cfg, policy, baseline: limits[field], minRows: limits.minWorkRows ?? 1, kind: 'first', reason: 'approved-baseline' }
  const target = last.target
  const rows = last.sets.filter(row => !isWarmupRow(row))
  const goal = target[field]
  const doseComplete = Number.isInteger(target.sets) && target.sets > 0 && rows.length === target.sets && last.sets.length === rows.length
    && rows.every(row => row.done === true && withinRowBounds(row, limits, state.unit, target)
      && measurementAllowsProgression(row, limits)
      && Number.isFinite(row[field]) && row[field] >= goal
      && (cfg.mode === 'distance'
        ? near(row.w ?? 0, target.weight ?? 0)
        : ['min', 'speed', 'incline', 'level'].filter(key => key !== field)
          .every(key => near(row[key] ?? 0, target[key] ?? 0))))
  const next = goal + policy.increment / scale
  const increase = doseComplete && next <= cap
  return { cfg: { ...cfg, [field]: increase ? next : goal }, policy, baseline: limits[field], minRows: limits.minWorkRows ?? 1, kind: increase ? 'up' : 'hold',
    reason: increase ? 'approved-step' : doseComplete ? 'clinical-cap' : 'incomplete-or-incomparable-dose' }
}
