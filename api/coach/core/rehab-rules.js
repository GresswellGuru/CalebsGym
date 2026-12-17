const HOUR = 3600000
const numberIn = (value, min, max) => Number.isFinite(value) && Number.isFinite(max) && value >= min && value <= max

// A block reference expands to all of its members. All prerequisites are local
// to the same workout. Reject dangling references and cycles before planning.
export function readRehabRules(prescription) {
  const exercises = prescription.exercises || {}
  const blocks = prescription.blocks === undefined ? {} : prescription.blocks
  if (!blocks || typeof blocks !== 'object' || Array.isArray(blocks)) return null
  const known = id => typeof id === 'string' && Object.hasOwn(exercises, id)
  const knownBlock = id => typeof id === 'string' && Object.hasOwn(blocks, id)
  const blockList = Object.values(blocks)
  for (const block of blockList) {
    if (!Array.isArray(block?.exercises) || !block.exercises.length || !block.exercises.every(known)
      || (block.after !== undefined && (!Array.isArray(block.after) || !block.after.every(knownBlock)))) return null
  }
  const members = names => names.flatMap(name => blocks[name].exercises)
  const timing = new Map()
  /** @type {Map<string, string[]>} */
  const dependencies = new Map()
  for (const block of blockList) {
    const prerequisites = members(block.after || [])
    for (const id of block.exercises) {
      if (prerequisites.length) dependencies.set(id, [...(dependencies.get(id) || []), ...prerequisites])
    }
  }
  for (const [id, limits] of Object.entries(exercises)) {
    const { rehab, after = [], afterBlocks = [] } = limits || {}
    if (!Array.isArray(after) || !after.every(known) || !Array.isArray(afterBlocks) || !afterBlocks.every(knownBlock)) return null
    const prerequisites = [...new Set([...(dependencies.get(id) || []), ...after, ...members(afterBlocks)])]
    if (prerequisites.length) dependencies.set(id, prerequisites)
    if (rehab === undefined) continue
    const { startsAt, intervalHours, windowHours, recoveryHours = 0, reps, sec, m, min } = rehab || {}
    const { minWorkRows, maxRows, maxReps, maxSeconds, maxMetres, mode = 'reps' } = limits
    const target = mode === 'reps' ? { reps } : mode === 'time' ? { sec } : mode === 'distance' ? { m } : { min }
    const field = Object.keys(target)[0]
    const value = target[field]
    const cap = mode === 'reps' ? maxReps : mode === 'time' ? maxSeconds : mode === 'distance' ? maxMetres : maxSeconds / 60
    if (!Number.isSafeInteger(startsAt) || ![intervalHours, windowHours, recoveryHours]
      .every(hours => Number.isSafeInteger(hours * HOUR) && typeof hours === 'number')
      || windowHours <= 0 || intervalHours < windowHours || recoveryHours < 0
      || !Number.isInteger(minWorkRows) || minWorkRows < 1 || !(minWorkRows <= maxRows)
      || !['reps', 'time', 'distance', 'cardio'].includes(mode)
      || Object.entries({ reps, sec, m, min }).some(([key, v]) => key !== field && v !== undefined)
      || (value !== undefined && (!numberIn(value, Number.MIN_VALUE, cap) || (mode === 'reps' && !Number.isInteger(value))))) return null
    timing.set(id, { startsAt, interval: intervalHours * HOUR, window: windowHours * HOUR,
      recovery: recoveryHours * HOUR, reps, seconds: sec ?? (min == null ? undefined : min * 60), metres: m,
      target: value === undefined ? {} : target, minimum: minWorkRows, limits })
  }
  const visited = new Set(), pending = new Set()
  function acyclic(id) {
    if (pending.has(id)) return false
    if (visited.has(id)) return true
    pending.add(id)
    if (!(dependencies.get(id) || []).every(acyclic)) return false
    pending.delete(id)
    visited.add(id)
    return true
  }
  return [...dependencies.keys()].every(acyclic) ? { timing, dependencies } : null
}
