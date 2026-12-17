// Shared by profile PUT and the client merge. Event IDs are immutable. Retain differing
// payloads with the same ID so the planner can block on a collision instead of picking a winner.
export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
}

export function mergeFitnessEvents(epoch, ...lists) {
  const events = new Map()
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const event of list) {
      if (event?.epoch !== epoch || typeof event.id !== 'string') continue
      const record = canonical(event)
      const key = event.id + '\n' + JSON.stringify(record)
      events.set(key, record)
    }
  }
  return [...events.keys()].sort().map(key => events.get(key))
}
