// @vitest-environment happy-dom

/* Data safety on the phone (owner, 2026-10-14: "make sure data is never ever lost"). A phone in
   local mode has no server: the file mirror in the app's data directory is the copy that survives
   a WebView whose storage iOS evicted, or localStorage the WebView had not written to disk yet when
   the app was killed. Real modules: store/useStore.js, lib/mobile.js. Mocked: the Capacitor
   plugins, with an in-memory Directory.Data. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  vi.stubEnv('VITE_MOBILE', '1')
  return { files: new Map() }
})
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA', Documents: 'DOCUMENTS', Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    readFile: async ({ path, directory }) => {
      const k = directory + '/' + path
      if (!h.files.has(k)) throw new Error('File does not exist')
      return { data: h.files.get(k) }
    },
    writeFile: async ({ path, directory, data }) => { h.files.set(directory + '/' + path, data); return { uri: 'file://' + path } },
    rename: async ({ from, to, directory }) => { h.files.set(directory + '/' + to, h.files.get(directory + '/' + from)); h.files.delete(directory + '/' + from) },
  },
}))
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: { cancel: async () => {}, checkPermissions: async () => ({ display: 'granted' }), requestPermissions: async () => ({ display: 'granted' }), schedule: async () => {} },
}))
vi.mock('@capacitor/app', () => ({ App: { addListener: () => ({ remove() {} }) } }))
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'ios', isNativePlatform: () => true }, registerPlugin: () => ({ setEnabled: async () => {} }) }))

const readFile = name => { const v = h.files.get('DATA/' + name); return v == null ? null : JSON.parse(v) }
const tick = () => new Promise(r => setTimeout(r, 20))
const workout = id => ({ id, d: '2026-10-10', start: 1, end: 2, entries: [] })

let stores = []
async function freshStore() {
  vi.resetModules()
  const { useStore } = await import('./useStore.js')
  stores.push(useStore)
  return useStore
}
// A phone in local mode with a history and a workout running, in localStorage and in the file.
async function localPhone() {
  const { DEF } = await import('./useStore.js')
  const S = { ...JSON.parse(JSON.stringify(DEF)), _ts: 5000, workouts: [workout('w1'), workout('w2')],
    active: { id: 'run', d: '2026-10-14', start: 4000, cur: 0, entries: [{ id: '0025', target: { mode: 'reps' }, sets: [{ w: 60, r: 8, done: false }, { w: 60, r: 8, done: false }] }] } }
  h.files.clear()
  localStorage.clear()
  h.files.set('DATA/opengym-remote.json', JSON.stringify({ mode: 'local' }))
  h.files.set('DATA/opengym-state.json', JSON.stringify(S))
  localStorage.setItem('gym_state_v1', JSON.stringify(S))
  localStorage.setItem('gym_guest', '1')
  return S
}

afterEach(async () => {
  window.dispatchEvent(new Event('pagehide'))
  await tick()
  for (const s of stores) s.setState({ user: null, ready: false })
  stores = []
  localStorage.clear()
})

// Each test loads the store afresh: slow on a busy machine, so a longer limit than the default.
describe('a phone with no server', { timeout: 30000 }, () => {
  beforeEach(() => { h.files.clear() })

  it('a ticked set is in the file at once, not after the usual wait', async () => {
    await localPhone()
    const useStore = await freshStore()
    await useStore.getState().boot()
    useStore.getState().update(s => { s.active.entries[0].sets[0].done = true })
    await tick()                                    // far less than the 800 ms of other changes
    expect(readFile('opengym-state.json').active.entries[0].sets.map(x => x.done)).toEqual([true, false])
    expect(h.files.has('DATA/opengym-state.next.json')).toBe(false)
  })

  // #1089: a value typed into a set is not a move. Typing "102.5" used to write the whole
  // profile to the file five times; it waits the usual 800 ms like any other change.
  it('a typed weight waits the usual 800 ms, and goes once', async () => {
    await localPhone()
    const useStore = await freshStore()
    await useStore.getState().boot()
    const fs = (await import('@capacitor/filesystem')).Filesystem
    const writes = vi.spyOn(fs, 'writeFile')
    for (const w of [1, 10, 102, 102.5]) useStore.getState().update(s => { s.active.entries[0].sets[0].w = w })
    await tick()
    expect(readFile('opengym-state.json').active.entries[0].sets[0].w).toBe(60)
    await new Promise(r => setTimeout(r, 850))
    expect(readFile('opengym-state.json').active.entries[0].sets[0].w).toBe(102.5)
    expect(writes.mock.calls.filter(([o]) => o.path === 'opengym-state.next.json')).toHaveLength(1)   // the whole copy, once
  })

  it('an added set and a ticked side are in the file at once', async () => {
    await localPhone()
    const useStore = await freshStore()
    await useStore.getState().boot()
    useStore.getState().update(s => { s.active.entries[0].sets.push({ w: 60, r: 8, done: false }) })
    await tick()
    expect(readFile('opengym-state.json').active.entries[0].sets).toHaveLength(3)
    useStore.getState().update(s => { s.active.entries[0].sets[2] = { w: 60, r: 8, done: false, sides: { L: { w: 60, r: 4, done: true }, R: { w: 60, r: 4, done: false } } } })
    await tick()
    expect(readFile('opengym-state.json').active.entries[0].sets[2].sides.L.done).toBe(true)
  })

  it('a finished workout is in the file at once too', async () => {
    await localPhone()
    const useStore = await freshStore()
    await useStore.getState().boot()
    useStore.getState().update(s => { s.workouts.push({ ...s.active, end: 9000 }); s.active = null })
    await tick()
    const file = readFile('opengym-state.json')
    expect(file.active).toBeNull()
    expect(file.workouts.map(w => w.id)).toEqual(['w1', 'w2', 'run'])
  })

  it('storage evicted: the file brings everything back, and the store says ready only then', async () => {
    await localPhone()
    localStorage.clear()
    const useStore = await freshStore()
    expect(useStore.getState().ready).toBe(false)
    expect(useStore.getState().S.workouts).toEqual([])
    await useStore.getState().boot()
    expect(useStore.getState().ready).toBe(true)
    expect(useStore.getState().S.workouts.map(w => w.id)).toEqual(['w1', 'w2'])
    expect(useStore.getState().S.active.id).toBe('run')
  })

  it('saveNow writes the copy to the file without waiting', async () => {
    await localPhone()
    const useStore = await freshStore()
    await useStore.getState().boot()
    useStore.getState().update(s => { s.restSec = 75 })
    expect(readFile('opengym-state.json').restSec).not.toBe(75)
    await useStore.getState().saveNow()
    expect(readFile('opengym-state.json').restSec).toBe(75)
  })

  it('going to the background (Capacitor\'s pause) writes a change still waiting', async () => {
    await localPhone()
    const useStore = await freshStore()
    await useStore.getState().boot()
    useStore.getState().update(s => { s.restSec = 80 })
    document.dispatchEvent(new Event('pause'))
    await tick()
    expect(readFile('opengym-state.json').restSec).toBe(80)
  })

  it('deleting the last workout writes the empty list to the file at once', async () => {
    const { DEF } = await import('./useStore.js')
    const S = { ...JSON.parse(JSON.stringify(DEF)), _ts: 1000, workouts: [workout('w1')] }
    h.files.clear()
    localStorage.clear()
    h.files.set('DATA/opengym-remote.json', JSON.stringify({ mode: 'local' }))
    h.files.set('DATA/opengym-state.json', JSON.stringify(S))
    localStorage.setItem('gym_state_v1', JSON.stringify(S))
    localStorage.setItem('gym_guest', '1')
    const useStore = await freshStore()
    await useStore.getState().boot()
    useStore.getState().update(s => { s.workouts = [] })
    await tick()
    expect(readFile('opengym-state.json').workouts).toEqual([])
  })

  it('boot keeps newer localStorage after deleting the last workout if the file mirror is stale', async () => {
    const { DEF } = await import('./useStore.js')
    const stale = { ...JSON.parse(JSON.stringify(DEF)), _ts: 1000, workouts: [workout('w1')] }
    const newer = { ...JSON.parse(JSON.stringify(DEF)), _ts: 2000, workouts: [], deleted: { workouts: { w1: 2000 } } }
    h.files.clear()
    localStorage.clear()
    h.files.set('DATA/opengym-remote.json', JSON.stringify({ mode: 'local' }))
    h.files.set('DATA/opengym-state.json', JSON.stringify(stale))
    localStorage.setItem('gym_state_v1', JSON.stringify(newer))
    localStorage.setItem('gym_guest', '1')
    const useStore = await freshStore()
    await useStore.getState().boot()
    await tick()
    expect(useStore.getState().S.workouts).toEqual([])
    expect(readFile('opengym-state.json').workouts).toEqual([])
    expect(readFile('opengym-state.json')._ts).toBe(2000)
  })

  it('boot keeps newer settings and day notes when lists are empty and the file mirror is stale', async () => {
    const { DEF } = await import('./useStore.js')
    const stale = { ...JSON.parse(JSON.stringify(DEF)), _ts: 1000, restSec: 90, dayNotes: {} }
    const newer = { ...JSON.parse(JSON.stringify(DEF)), _ts: 2000, restSec: 120, dayNotes: { '2026-10-14': { tag: 'rest', text: 'recovery', _ts: 2000 } } }
    h.files.clear()
    localStorage.clear()
    h.files.set('DATA/opengym-remote.json', JSON.stringify({ mode: 'local' }))
    h.files.set('DATA/opengym-state.json', JSON.stringify(stale))
    localStorage.setItem('gym_state_v1', JSON.stringify(newer))
    localStorage.setItem('gym_guest', '1')
    const useStore = await freshStore()
    await useStore.getState().boot()
    await tick()
    expect(useStore.getState().S.restSec).toBe(120)
    expect(useStore.getState().S.dayNotes['2026-10-14'].text).toBe('recovery')
    expect(readFile('opengym-state.json').restSec).toBe(120)
    expect(readFile('opengym-state.json')._ts).toBe(2000)
  })
})

it('restores coach inputs offline, then launches and records through the native flow', { timeout: 30000 }, async () => {
  await localPhone()
  const initial = await freshStore()
  await initial.getState().boot()
  const { recordCoachEvent } = await import('../lib/fitness-coach/profile.js')
  const at = Date.now()
  const goals = [{ exerciseIds: ['0025'], muscles: ['chest'], windowDays: 7, minimum: 1, ideal: 2, priority: 1 }]
  const prescription = { validUntil: at + 60000, maxCheckInAgeMs: 60000, exercises: {
    '0025': { maxKg: 200, maxReps: 20, maxRows: 8, response: { minPain: 4, action: 'reduce', maxKg: 20 } },
  } }
  const value = { pain: 5, swelling: 'more' }
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline'))
  try {
    initial.getState().update(s => {
      s.active = null
      s.weighIn = false
      recordCoachEvent(s, { kind: 'goals', value: goals, id: 'g', at })
      recordCoachEvent(s, { kind: 'prescription', value: prescription, id: 'p', at })
      recordCoachEvent(s, { kind: 'checkIn', value, id: 'c', at })
    })
    await initial.getState().saveNow()
    localStorage.clear()
    const store = await freshStore()
    await store.getState().boot()
    const { readCoachProfile } = await import('../lib/fitness-coach/profile.js')
    const { startCoachedSession, finishWorkoutNow } = await import('../sheets.jsx')
    const { setNav } = await import('../lib/nav.js')
    const navigate = vi.fn()
    setNav(navigate)
    const profile = readCoachProfile(store.getState().S, Date.now())
    expect(profile).toMatchObject({ goals, prescription, recovery: { status: 'fresh', at, observation: value } })

    const onBlocked = vi.fn()
    startCoachedSession({ minutes: 1 }, { onBlocked })
    expect(onBlocked).toHaveBeenCalledWith('no-safe-session')
    expect(store.getState().S.active).toBeNull()
    const { planFromProfile } = await import('../lib/fitness-coach/plan.js')
    const { todayISO } = await import('../lib/format.ts')
    const day = todayISO()
    const review = planFromProfile(store.getState().S, { now: Date.now(), day, minutes: 15 })
    startCoachedSession({ minutes: 30, preview: { ...review, day, unit: store.getState().S.unit, requestedMinutes: 15 } }, { onBlocked })
    expect(onBlocked).toHaveBeenLastCalledWith('preview-changed')
    expect(store.getState().S.active).toBeNull()
    startCoachedSession({ minutes: 15 })
    const active = store.getState().S.active
    expect(active.entries.map(e => e.id)).toEqual(['0025'])
    expect(active.entries[0].noProg).toBe(true)
    expect(active.routineIds).toEqual([])
    expect(navigate).toHaveBeenCalledWith('/workout')
    expect(active.entries[0].sets.every(set => !set.done)).toBe(true)
    store.getState().update(s => { s.active.entries[0].sets[0].done = true })
    finishWorkoutNow()
    await store.getState().saveNow()
    setNav(() => {})
    localStorage.clear()
    const restarted = await freshStore()
    await restarted.getState().boot()
    const { S } = restarted.getState()
    expect(S.active).toBeNull()
    expect(S.workouts.filter(w => w.id === active.id)).toHaveLength(1)
    expect(S.workouts.find(w => w.id === active.id).entries[0].sets.map(set => !!set.done)).toEqual([true, false, false])
    expect(S.routines).toEqual([])
    expect(readCoachProfile(S, Date.now())).toEqual(profile)
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})


it('persists a reviewed adaptation and completed actuals through an offline native restart', { timeout: 30000 }, async () => {
  await localPhone()
  const store = await freshStore()
  await store.getState().boot()
  const { recordCoachEvent } = await import('../lib/fitness-coach/profile.js')
  const { previewWorkoutAdaptation } = await import('../lib/fitness-coach/adapt.ts')
  const { startCoachedSession } = await import('../sheets.jsx')
  const now = Date.now()
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline'))
  try {
    store.getState().update(s => {
      s.active = null
      recordCoachEvent(s, { id: 'goal', kind: 'goals', at: now, value: [
        { exerciseIds: ['0025'], muscles: ['chest'], windowDays: 7, ideal: 1, minimum: 1, priority: 1 },
      ] })
      recordCoachEvent(s, { id: 'approval', kind: 'prescription', at: now, value: {
        validUntil: now + 60000, maxCheckInAgeMs: 60000,
        exercises: { '0025': { maxRows: 8, maxKg: 100, maxReps: 20,
          response: { swelling: 'more', action: 'exclude' } } },
      } })
      recordCoachEvent(s, { id: 'check', kind: 'checkIn', at: now, value: { pain: 2, swelling: 'same' } })
    })
    startCoachedSession({ minutes: 45 })
    const id = store.getState().S.active.id
    const request = { minutes: 15, checkIn: { id: 'new-check', at: Math.max(Date.now(), now + 1), value: { pain: 6, swelling: 'more' } } }
    const beforeLogging = previewWorkoutAdaptation(store.getState().S, { ...request, now: Date.now() })
    const actual = { r: 6, w: 20, done: true, rir: 2, note: 'synthetic' }
    store.getState().update(s => Object.assign(s.active.entries[0].sets[0], actual))
    expect(store.getState().adaptCoachedWorkout(request, beforeLogging)).toBe(false)
    expect(store.getState().S.fitnessCoachEvents.some(event => event.id === 'new-check')).toBe(false)
    const review = previewWorkoutAdaptation(store.getState().S, { ...request, now: Date.now() })
    expect(store.getState().adaptCoachedWorkout(request, review)).toBe(true)
    await store.getState().saveNow()
    localStorage.clear()

    const restarted = await freshStore()
    await restarted.getState().boot()
    expect(restarted.getState().S.active).toMatchObject({ id, coach: { minutes: 15 },
      entries: [{ id: '0025', noProg: true, sets: [actual] }] })
    expect(restarted.getState().S.fitnessCoachEvents.some(event => event.id === 'new-check')).toBe(true)
    const { finishWorkoutNow: finishAfterRestart } = await import('../sheets.jsx')
    finishAfterRestart()
    expect(restarted.getState().S.workouts.filter(workout => workout.id === id))
      .toMatchObject([{ entries: [{ sets: [actual] }] }])
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})

it('restores a brief manual activity from the native profile with the network offline', async () => {
  await localPhone()
  const initial = await freshStore()
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline'))
  try {
    await initial.getState().boot()
    const { activitiesOf, captureManualActivity } = await import('../lib/activities.js')
    const { todayISO } = await import('../lib/format.ts')
    const at = Date.now()
    const request = { id: 'skating', at, via: 'sheet', activity: {
      d: todayISO(), sport: 'skateboard', effort: 'moderate', note: 'Synthetic park session',
    } }
    initial.getState().update(s => captureManualActivity(s, request))
    await initial.getState().saveNow()
    localStorage.clear()
    const restarted = await freshStore()
    await restarted.getState().boot()
    expect(activitiesOf(restarted.getState().S)).toEqual([expect.objectContaining({
      id: 'm-skating', sport: 'skateboard', min: null, effort: 'moderate', recordedAt: at, capturedVia: 'sheet',
    })])
    expect(captureManualActivity({ ...restarted.getState().S }, request)).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
}, 30000)

it('restores persisted calendar programme while offline with held dose and stable occurrence', async () => {
  await localPhone()
  const initial = await freshStore()
  await initial.getState().boot()
  const { recordCoachEvent, readCoachProfile } = await import('../lib/fitness-coach/profile.js')
  const at = Date.now(), day = new Date(at).toISOString().slice(0, 10)
  const programme = { timeZone: 'UTC', effectiveOn: day, activeStage: 'one', activationId: 'activation', source: 'Synthetic', hold: false,
    stages: [{ id: 'one', label: 'Stage one', blocks: [{ id: 'cycle', label: 'Independent cycle', sport: 'cycling', cadence: 'alternate', anchor: day, dose: null }] }] }
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline'))
  try {
    initial.getState().update(s => recordCoachEvent(s, { id: 'calendar', kind: 'prescription', at, value: { exercises: {}, validUntil: at + 86400000, programme } }))
    const before = readCoachProfile(initial.getState().S, at).programme
    expect(before.occurrences[0]).toMatchObject({ status: 'held', id: `calendar:activation:cycle:${day}` })
    await initial.getState().saveNow()
    localStorage.clear()
    const restarted = await freshStore()
    await restarted.getState().boot()
    expect(readCoachProfile(restarted.getState().S, at).programme).toEqual(before)
    expect(fetch).not.toHaveBeenCalled()
  } finally { fetch.mockRestore() }
})

it('restores an active calendar prescription offline and retains actual attribution after finish', { timeout: 30000 }, async () => {
  await localPhone()
  const initial = await freshStore()
  await initial.getState().boot()
  const { calendarFixture } = await import('../lib/fitness-coach/calendar-rehab.fixture.js')
  const now = Date.now()
  initial.getState().update(s => Object.assign(s, calendarFixture(now), { active: null, weighIn: false }))
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline'))
  try {
    const { startCoachedSession } = await import('../sheets.jsx')
    const { setNav } = await import('../lib/nav.js')
    setNav(vi.fn())
    startCoachedSession({ minutes: 15 })
    const active = initial.getState().S.active
    expect(active.entries[0].target.calendarOccurrence.blockId).toBe('daily')
    initial.getState().update(s => { s.active.entries[0].sets[0].done = true; s.active.entries[0].sets[0].at = Date.now() })
    await initial.getState().saveNow()
    localStorage.clear()
    const restarted = await freshStore()
    await restarted.getState().boot()
    expect(restarted.getState().S.active.id).toBe(active.id)
    expect(restarted.getState().S.active.entries[0].sets.map(row => !!row.done)).toEqual([true, false])
    const { finishWorkoutNow } = await import('../sheets.jsx')
    restarted.getState().update(s => { s.active.entries[0].sets[1].done = true; s.active.entries[0].sets[1].at = Date.now() })
    finishWorkoutNow()
    await restarted.getState().saveNow()
    localStorage.clear()
    const history = await freshStore()
    await history.getState().boot()
    const { currentLimits } = await import('../lib/fitness-coach/plan.js')
    expect(history.getState().S.workouts.find(w => w.id === active.id).entries[0].target.calendarOccurrence).toEqual(active.entries[0].target.calendarOccurrence)
    expect(currentLimits(history.getState().S, Date.now()).programme.occurrences.map(o => [o.blockId, o.status])).toEqual([['daily', 'completed'], ['cycle', 'due']])
    expect(fetch).not.toHaveBeenCalled()
    setNav(() => {})
  } finally { fetch.mockRestore() }
})


it('retains an unsynced symptom observation beside concurrent connector evidence through native restart', { timeout: 30000 }, async () => {
  const { calendarFixture } = await import('../lib/fitness-coach/calendar-rehab.fixture.js')
  const { recordCoachEvent } = await import('../lib/fitness-coach/profile.js')
  const { mergeStates } = await import('../lib/sync-merge.ts')
  const { todaySnapshot } = await import('../lib/fitness-coach/today.js')
  await localPhone()
  const phone = await freshStore()
  await phone.getState().boot()
  const now = Date.now(), day = new Date(now).toISOString().slice(0, 10)
  const fixture = calendarFixture(now)
  fixture.fitnessCoachEvents.find(event => event.kind === 'prescription').value.priorLimits['0025'].response = { minPain: 4, action: 'exclude' }
  phone.getState().update(s => Object.assign(s, fixture, { active: null, weighIn: false }))
  const remote = structuredClone(phone.getState().S)
  remote.fitnessCoachEvents.push({ id: 'connector-report', kind: 'hqHistorical', epoch: 0, at: now, value: { kind: 'activity-range', sport: 'hike', count: 1 } })
  remote.edited = { ...remote.edited, fitnessCoachEvents: now + 100 }
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  try {
    phone.getState().update(s => recordCoachEvent(s, { id: 'offline-flare', kind: 'checkIn', at: now + 1, value: { pain: 8, swelling: 'more' } }))
    await phone.getState().saveNow()
    localStorage.clear()
    const restored = await freshStore()
    await restored.getState().boot()
    const merged = mergeStates(remote, restored.getState().S)
    expect(merged.fitnessCoachEvents.map(event => event.id)).toContain('offline-flare')
    expect(merged.fitnessCoachEvents.map(event => event.id)).toContain('connector-report')
    const daily = todaySnapshot(merged, { now: now + 2, day, minutes: 15 })
    expect(daily.recovery.observation).toEqual({ pain: 8, swelling: 'more' })
    expect(daily.workout.entries).toEqual([])
    expect(daily.programme.occurrences.find(item => item.blockId === 'daily').status).toBe('held')
    expect(fetch).not.toHaveBeenCalled()
  } finally { fetch.mockRestore() }
})

it('restores and merges recovery saved offline even without a prescription', { timeout: 30000 }, async () => {
  const { recordCoachEvent, readCoachProfile } = await import('../lib/fitness-coach/profile.js')
  const { mergeStates } = await import('../lib/sync-merge.ts')
  const { todaySnapshot } = await import('../lib/fitness-coach/today.js')
  await localPhone()
  const phone = await freshStore()
  await phone.getState().boot()
  const at = Date.parse('2026-12-22T00:01:00+11:00')
  const now = at + 1000
  phone.getState().update(s => {
    recordCoachEvent(s, { id: 'old-observation', kind: 'checkIn', at: at - 86400000, value: { pain: 2, swelling: 'same' } })
  })
  const remote = structuredClone(phone.getState().S)
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  try {
    phone.getState().update(s => recordCoachEvent(s, { id: 'new-observation', kind: 'checkIn', at, value: { pain: 3, swelling: 'less' } }))
    await tick() // the saved observation must reach the mirror without the usual debounce
    expect(readFile('opengym-state.json').fitnessCoachEvents.some(event => event.id === 'new-observation')).toBe(true)
    localStorage.clear()
    const restored = await freshStore()
    await restored.getState().boot()
    const merged = mergeStates(remote, restored.getState().S)
    expect(readCoachProfile(merged, now).recovery).toEqual({
      status: 'unassessed', at: Date.parse('2026-12-21T13:01:00Z'), observation: { pain: 3, swelling: 'less' },
    })
    const daily = todaySnapshot(merged, { now, day: '2026-12-22', minutes: 60 })
    expect(daily.workout).toMatchObject({ entries: [], reason: 'approval-unavailable' })
    expect(fetch).not.toHaveBeenCalled()
  } finally { fetch.mockRestore() }
})
