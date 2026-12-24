import { setLang } from '../lib/i18n.js'
import { todayISO } from '../lib/format.ts'
// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import Home from './Home.jsx'
import { ProgrammeEditor } from '../components/RehabProgramme.jsx'
import { activitiesOf } from '../lib/activities.js'
import Workout from './Workout.jsx'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { readCoachProfile, recordCoachEvent } from '../lib/fitness-coach/profile.js'
import { setNav } from '../lib/nav.js'
import { finishWorkoutNow } from '../sheets.jsx'

let root, host
function Shell({ showWorkout }) {
  return <MemoryRouter><ShellContents showWorkout={showWorkout} /></MemoryRouter>
}
function ShellContents({ showWorkout }) {
  const location = useLocation()
  const sheets = useUI(s => s.sheets)
  const active = useStore(s => s.S.active)
  return <div data-shell-path={location.pathname}>{(showWorkout || location.pathname === '/workout') && active ? <Workout /> : <Home />}{sheets.map(sheet => <div key={sheet.id}>
    {sheet.render(() => useUI.getState().closeSheet(sheet.id))}
  </div>)}</div>
}
function mount(showWorkout = false) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  act(() => root.render(<Shell showWorkout={showWorkout} />))
}
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  useUI.getState().closeAll()
  localStorage.clear()
  setNav(() => {})
  vi.restoreAllMocks()
})
const button = name => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === name)
const click = name => act(() => button(name).click())
const observation = (s, at = Date.now()) => recordCoachEvent(s, {
  id: 'check', kind: 'checkIn', at, value: { pain: 2, swelling: 'same' },
})
const seed = ({ check = true, conflict = false } = {}) => {
  const s = structuredClone(DEF)
  s.weighIn = false
  const at = Date.now()
  const limits = { maxKg: 100, maxRows: 8, maxReps: 20, response: { minPain: 4, action: 'exclude' } }
  recordCoachEvent(s, { kind: 'goals', id: 'g', at, value: [
    { exerciseIds: ['0025', '0047'], muscles: ['chest'], windowDays: 7, minimum: 1, ideal: 1, priority: 1 },
  ] })
  const value = { validUntil: at + 60000, maxCheckInAgeMs: 60000, exercises: { '0025': limits, '0047': limits } }
  recordCoachEvent(s, { kind: 'prescription', id: 'p', at, value })
  if (conflict) s.fitnessCoachEvents.push({ ...s.fitnessCoachEvents.find(x => x.id === 'p'), id: 'other', value: { ...value, exercises: {} } })
  if (check) observation(s)
  useStore.setState({ S: s, user: null, ready: false })
}

const seedOpenEndedProgrammeWithPriorValidity = validity => {
  seed()
  const now = Date.now()
  const day = new Date().toISOString().slice(0, 10)
  useStore.getState().update(s => {
    s.routines = [{ id: 'synthetic-rehab', name: 'Synthetic rehab', prog: 'off',
      ex: [{ id: '0025', sets: 2, reps: 5, weight: 20 }] }]
    s.fitnessCoachEvents = s.fitnessCoachEvents.filter(event => event.kind !== 'prescription')
    recordCoachEvent(s, { kind: 'prescription', id: 'open-ended-rehab', at: now, value: {
      validUntil: null, openEnded: true,
      priorValidUntil: validity === 'expired' ? now - 1000 : null,
      priorOpenEnded: validity === 'confirmed-open-ended',
      priorMaxCheckInAgeMs: 60000,
      priorLimits: { '0025': { maxKg: 100, maxRows: 8, maxReps: 20 } },
      exercises: {},
      programme: { source: 'Synthetic confirmed instructions', timeZone: 'UTC', effectiveOn: day,
        activeStage: 'stage', activationId: 'activation', hold: false,
        stages: [{ id: 'stage', label: 'Synthetic stage', blocks: [{ id: 'block', label: 'Synthetic dose',
          cadence: 'daily', anchor: day, routineId: 'synthetic-rehab',
          dose: { exercises: [{ id: '0025', rows: 2, reps: 5, kg: 20 }] } }] }] },
    } })
  })
  useStore.setState({ user: { id: 'synthetic-owner', name: 'Synthetic' } })
}

it.each(['expired', 'unknown'])('explains %s prior approval under a confirmed open-ended programme on Home and in adaptive setup', validity => {
  seedOpenEndedProgrammeWithPriorValidity(validity)
  mount()
  const status = validity === 'expired'
    ? 'Prior exercise approval: Prescription expired. Ask your clinician to review or renew it.'
    : 'Prior exercise approval: Prescription validity is unknown.'
  expect(host.querySelector('[aria-label="Daily trainer"]').textContent).toContain(status)
  expect(host.querySelector('[aria-label="Daily trainer"]').textContent).not.toContain('No current prescription is available.')
  expect(button('Review rehabilitation programme')).toBeTruthy()
  click('Review rehabilitation programme')
  expect(host.querySelector('[data-shell-path]').dataset.shellPath).toBe('/settings')
  act(() => useUI.getState().closeAll())

  click('Start adaptive workout')
  expect(host.querySelector('[data-adaptive-workout]').textContent).toContain(status)
  expect(host.querySelector('[data-adaptive-workout]').textContent).not.toContain('No current prescription is available.')
  const review = [...host.querySelector('[data-adaptive-workout]').querySelectorAll('button')]
    .find(item => item.textContent.trim() === 'Review rehabilitation programme')
  expect(review).toBeTruthy()
  act(() => review.click())
  expect(host.querySelector('[data-shell-path]').dataset.shellPath).toBe('/settings')
  click('Generate workout')
  expect(button('Start workout')).toBeUndefined()
  expect(useStore.getState().S.active).toBeNull()
})

it('keeps an explicitly open-ended prior exercise approval eligible', () => {
  seedOpenEndedProgrammeWithPriorValidity('confirmed-open-ended')
  mount()
  expect(host.querySelector('[aria-label="Daily trainer"]').textContent).not.toContain('Prior exercise approval')
  expect(button('Review rehabilitation programme')).toBeUndefined()
  click('Start adaptive workout')
  click('Generate workout')
  expect(host.querySelector('[data-adaptive-workout]').textContent).not.toContain('Prior exercise approval')
  expect(host.querySelector('[data-adaptive-workout]').textContent).not.toContain('Prescription validity is unknown.')
  expect(host.querySelector('[data-adaptive-workout]').textContent).not.toContain('Prescription expired.')
})

it('puts a direct adaptive action before secondary goal details on Home', () => {
  seed()
  mount()
  const trainer = host.querySelector('[aria-label="Daily trainer"]')
  expect(trainer).toBeTruthy()
  const primary = button('Start adaptive workout')
  expect(primary).toBeTruthy()
  expect(button('Update recovery')).toBeTruthy()
  expect(primary.compareDocumentPosition(button('Update recovery')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  act(() => primary.click())
  expect(host.querySelector('[data-adaptive-workout]')).toBeTruthy()
  expect(button('Generate workout')).toBeTruthy()
  click('Generate workout')
  expect(host.querySelector('[data-adaptive-preview]')).toBeTruthy()
  click('Start workout')
  expect(useStore.getState().S.active.entries.length).toBeGreaterThan(0)
  expect(useStore.getState().S.workouts).toHaveLength(0)
})

it('offers a reviewed adaptive preview for a confirmed open-ended prescription without displaying an expiry', () => {
  seed()
  useStore.getState().update(s => recordCoachEvent(s, { kind: 'prescription', id: 'open-ended', at: Date.now(),
    value: { ...s.fitnessCoachEvents.find(event => event.kind === 'prescription').value, validUntil: null, openEnded: true } }))
  mount()
  expect(host.textContent).not.toContain('Prescription expired.')
  click('Start adaptive workout')
  click('Generate workout')
  expect(button('Start workout')).toBeTruthy()
  expect(host.textContent).not.toContain('Prescription expired.')
})

it('makes the existing active session the Daily Trainer primary action', () => {
  seed()
  mount()
  click('Start adaptive workout')
  click('Generate workout')
  click('Start workout')

  const active = useStore.getState().S.active
  expect(active?.id).toBeTruthy()
  act(() => useStore.getState().update(s => Object.assign(s.active.entries[0].sets[0], {
    r: 6, w: 20, done: true, rir: 2,
  })))
  const logged = structuredClone(useStore.getState().S.active.entries[0].sets[0])
  const trainer = host.querySelector('[aria-label="Daily trainer"]')
  expect(trainer).toBeTruthy()
  expect(button('Resume workout')).toBeTruthy()
  expect(button('Adapt remaining workout')).toBeTruthy()
  expect(button('Start adaptive workout')).toBeUndefined()
  expect(button('Update recovery')).toBeTruthy()
  expect(useStore.getState().S.active.id).toBe(active.id)
  click('Adapt remaining workout')
  expect(host.querySelector('[data-workout-adaptation]')).toBeTruthy()
  click('Review changes')
  click('Apply changes')
  expect(useStore.getState().S.active.id).toBe(active.id)
  expect(useStore.getState().S.active.entries[0].sets[0]).toEqual(logged)
  expect(useStore.getState().S.workouts).toHaveLength(0)
  click('Resume workout')
  expect(host.querySelector('[aria-label="Workout options"]')).toBeTruthy()
  expect(useStore.getState().S.active.id).toBe(active.id)
})

it('keeps an open saved-workout editor separate from active-session adaptation', () => {
  const s = structuredClone(DEF)
  s.active = { id: 'saved-session', editingWorkoutId: 'saved-session', d: '2026-12-23', start: Date.now(),
    cur: 0, entries: [{ id: '0025', target: { mode: 'reps', sets: 1, reps: 5 }, sets: [{ r: 5, done: true }] }] }
  useStore.setState({ S: s, user: null, ready: false })
  mount()
  const trainer = host.querySelector('[aria-label="Daily trainer"]')
  expect(trainer).toBeTruthy()
  expect(trainer.querySelector('button')?.textContent.trim()).toBe('Edit')
  expect(button('Resume workout')).toBeUndefined()
  expect(button('Adapt remaining workout')).toBeUndefined()
  expect(useStore.getState().S.active.editingWorkoutId).toBe('saved-session')
  expect(useStore.getState().S.workouts).toHaveLength(0)
})

it('launches the reviewed workout once from Home offline and uses completed history', () => {
  seed()
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  const navigate = vi.fn()
  setNav(navigate)
  mount()
  click('Start adaptive workout')
  expect(host.textContent).toContain('Pain 2/10')
  click('Generate workout')
  const preview = [...host.querySelectorAll('[data-coach-exercise]')].map(el => el.dataset.coachExercise)
  expect(preview.length).toBeGreaterThan(0)
  const launch = button('Start workout')
  act(() => { launch.click(); launch.click() })
  const active = useStore.getState().S.active
  expect(active.entries.map(e => e.id)).toEqual(preview)
  expect(navigate).toHaveBeenCalledTimes(1)
  act(() => {
    useStore.getState().update(s => { s.active.entries[0].sets[0].done = true })
    finishWorkoutNow()
    useUI.getState().closeAll()
  })
  click('Start adaptive workout')
  click('Generate workout')
  expect(button('Start workout')).toBeUndefined()
  expect(fetch).not.toHaveBeenCalled()
})

it('keeps missing symptoms unknown and gives a clinical review route for conflicts', () => {
  seed({ check: false, conflict: true })
  mount()
  click('Start adaptive workout')
  expect(host.querySelector('select[aria-label="Pain (0–10)"]').value).toBe('')
  expect(host.querySelector('select[aria-label="Swelling"]').value).toBe('unknown')
  click('Generate workout')
  expect(host.textContent).toContain('Ask your clinician')
  expect(host.querySelector('details summary').textContent).toBe('Review prescription revisions')
  expect(button('Start workout')).toBeUndefined()
  const ordinary = button('Choose a different workout')
  expect(ordinary).toBeTruthy()
  act(() => ordinary.click())
  expect(host.textContent).toContain('Freestyle workout (pick as you go)')
  expect(host.textContent).toContain('Log an activity')
})

it('offers independent recovery and adaptive entry points on a signed-in profile with routines and no clinical events', () => {
  const s = structuredClone(DEF)
  s.routines = [{ id: 'daily', name: 'Level 2 Daily', prog: 'off', ex: [{ id: '0025', sets: 2, reps: 5 }] }]
  useStore.setState({ S: s, user: { id: 'synthetic', name: 'Synthetic' }, ready: false })
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  mount()
  expect(button('Set rehabilitation programme')).toBeUndefined()
  click('Update recovery')
  choose('Pain (0–10)', '3')
  choose('Swelling', 'same')
  click('Save')
  expect(host.querySelector('[data-adaptive-workout]').textContent).toContain('Pain 3/10')
  act(() => useUI.getState().closeAll())
  click('Start adaptive workout')
  expect(host.querySelector('[data-adaptive-workout]').textContent).toContain('Pain 3/10')
  expect(button('Generate workout')).toBeTruthy()
  expect(useStore.getState().S.routines[0].id).toBe('daily')
  expect(useStore.getState().S.active).toBeNull()
})

it('labels recovery as an independent update and confirms saved observations without clinical cadence wording', () => {
  const s = structuredClone(DEF)
  useStore.setState({ S: s, user: { id: 'synthetic', name: 'Synthetic' }, ready: false })
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  mount()
  click('Update recovery')
  expect(host.querySelectorAll('[data-adaptive-workout] select')).toHaveLength(2)
  choose('Pain (0–10)', '3')
  choose('Swelling', 'same')
  click('Save')
  const trainer = host.querySelector('[aria-label="Daily trainer"]')
  expect(trainer.textContent).toContain('Saved')
  expect(trainer.textContent).toContain('Pain 3/10')
  expect(trainer.textContent).toContain('Swelling: Same')
  expect(trainer.textContent).not.toContain('clinician confirmation')
  act(() => useUI.getState().closeAll())
  click('Update recovery')
  expect(host.querySelector('[data-adaptive-workout] select[aria-label="Pain (0–10)"]').value).toBe('3')
  expect(host.querySelector('[data-adaptive-workout] select[aria-label="Swelling"]').value).toBe('same')
})

it('allows independent recovery on stock local-only Home without introducing a coached workout entry', () => {
  useStore.setState({ S: structuredClone(DEF), user: null, ready: false })
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  mount()
  expect(button('Start adaptive workout')).toBeUndefined()
  click('Update recovery')
  const sheet = host.querySelector('[data-adaptive-workout]')
  expect(sheet.querySelectorAll('input,select')).toHaveLength(2)
  expect([...sheet.querySelectorAll('button')].map(b => b.textContent.trim())).toEqual(['Save'])
  choose('Pain (0–10)', '3')
  choose('Swelling', 'same')
  click('Save')
  expect(sheet.textContent).toContain('Pain 3/10')
  expect(sheet.textContent).toContain('No current prescription is available.')
  act(() => useUI.getState().closeAll())
  expect(host.querySelector('[aria-label="Recovery"]').textContent).toContain('Saved')
  expect(host.querySelector('[aria-label="Recovery"]').textContent).toContain('Pain 3/10')
  expect(button('Start adaptive workout')).toBeUndefined()
  click('Update recovery')
  expect(host.querySelector('select[aria-label="Pain (0–10)"]').value).toBe('3')
  expect(host.querySelector('select[aria-label="Swelling"]').value).toBe('same')
  expect(useStore.getState().S.fitnessCoachEvents.map(event => event.kind)).toEqual(['checkIn'])
  expect(useStore.getState().S.active).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
})

function choose(label, value) {
  const field = host.querySelector('[aria-label="' + label + '"]')
  act(() => {
    field.value = value
    field.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

it('updates recovery in place and discards a preview invalidated before launch', () => {
  seed()
  mount()
  click('Start adaptive workout')
  click('Generate workout')
  expect(button('Start workout')).toBeTruthy()
  act(() => useStore.getState().update(s => recordCoachEvent(s, {
    kind: 'checkIn', id: 'sync-check', at: Date.now(),
    value: { pain: 6, swelling: 'more' },
  })))
  click('Start workout')
  expect(useStore.getState().S.active).toBeNull()
  expect(host.textContent).toContain('check-in rules exclude')
  click('Update check-in')
  choose('Pain (0–10)', '2')
  choose('Swelling', 'same')
  click('Generate workout')
  expect(button('Start workout')).toBeTruthy()
})

it('saves recovery independently and reads it back after reopening', () => {
  seed({ check: false })
  useStore.getState().update(s => {
    s.fitnessCoachEvents = s.fitnessCoachEvents.filter(e => e.kind !== 'prescription')
    observation(s, Date.now() - 86400000)
  })
  mount()
  click('Update recovery')
  expect(button('Generate workout')).toBeUndefined()
  choose('Pain (0–10)', '3')
  choose('Swelling', 'less')
  click('Save')
  expect(host.textContent).toContain('Saved')
  expect(host.textContent).toContain('Pain 3/10')
  expect(host.textContent).toContain('No current prescription is available.')
  expect(useStore.getState().S.active).toBeNull()
  act(() => useUI.getState().closeAll())
  click('Update recovery')
  expect(host.textContent).toContain('Pain 3/10')
  expect(button('Generate workout')).toBeUndefined()
  expect(host.querySelector('select[aria-label="Pain (0–10)"]').value).toBe('3')
})

it.each(['held', 'expired'])('records observations from both Home entries with a %s programme', status => {
  seed({ check: false })
  const now = Date.now()
  useStore.getState().update(s => {
    s.fitnessCoachEvents = s.fitnessCoachEvents.filter(e => e.kind !== 'prescription')
    recordCoachEvent(s, { kind: 'prescription', id: 'synthetic-programme', at: now - 10000, value: {
      exercises: {}, validUntil: status === 'expired' ? now - 1 : now + 60000, maxCheckInAgeMs: 60000,
      programme: { source: 'Synthetic source', timeZone: 'UTC', effectiveOn: '2020-01-01',
        activeStage: 'one', activationId: 'initial', hold: status === 'held', stages: [{ id: 'one', label: 'Synthetic stage',
          blocks: [{ id: 'cycle', label: 'Synthetic cycle', cadence: 'daily', anchor: '2020-01-01', sport: 'cycling', dose: null }] }] },
    } })
  })
  mount()
  click('Update recovery')
  choose('Pain (0–10)', '5')
  choose('Swelling', 'more')
  click('Save')
  const sheet = () => host.querySelector('[data-adaptive-workout]')
  const message = status === 'held' ? 'Rehabilitation programme held.' : 'Prescription expired.'
  expect(sheet().textContent).toContain(message)
  expect(sheet().textContent).toContain('Pain 5/10')
  act(() => useUI.getState().closeAll())
  click('Start adaptive workout')
  click('Update check-in')
  choose('Pain (0–10)', '6')
  click('Save')
  expect(sheet().textContent).toContain('Pain 6/10')
  click('Generate workout')
  expect(sheet().textContent).toContain(message)
  expect(button('Start workout')).toBeUndefined()
  expect(useStore.getState().S.active).toBeNull()
})

it.each([false, true])('explains a transition-evidence hold before generation, even with no due occurrence (%s)', async pending => {
  const { calendarFixture } = await import('../lib/fitness-coach/calendar-rehab.fixture.js')
  const now = Date.now()
  const state = { ...structuredClone(DEF), ...calendarFixture(now), weighIn: false }
  const value = state.fitnessCoachEvents.find(event => event.id === 'program').value
  value.transition = { toStage: value.programme.activeStage, fromRevision: 'previous', at: now - 1000, occurrenceIds: [] }
  value.transitionEvidence = { workouts: [{ id: 'missing-corrected-actual', digest: 'synthetic-previous' }], activities: [] }
  if (pending) value.programme.effectiveOn = new Date(now + 86400000).toISOString().slice(0, 10)
  useStore.setState({ S: state, user: null, ready: false })
  mount()
  const trainer = host.querySelector('[aria-label="Daily trainer"]')
  expect(trainer.textContent).toContain('Stage transition evidence needs review.')
  expect(button('Update recovery')).toBeTruthy()
  click('Start adaptive workout')
  const sheet = host.querySelector('[data-adaptive-workout]')
  expect(sheet.textContent).toContain('Stage transition evidence needs review.')
  click('Generate workout')
  expect(sheet.textContent).toContain('Stage transition evidence needs review.')
  expect(button('Start workout')).toBeUndefined()
  expect([...sheet.querySelectorAll('button')].some(b => b.textContent === 'Choose a different workout')).toBe(true)
  expect(useStore.getState().S.active).toBeNull()
})

it('explains unknown prescription validity without implying expiry or clearance', () => {
  seed()
  useStore.getState().update(s => {
    const value = s.fitnessCoachEvents.find(event => event.kind === 'prescription').value
    value.validUntil = null
  })
  mount()
  expect(host.querySelector('[aria-label="Daily trainer"]').textContent).toContain('Prescription validity is unknown.')
  click('Start adaptive workout')
  const sheet = host.querySelector('[data-adaptive-workout]')
  expect(sheet.textContent).toContain('Prescription validity is unknown.')
  click('Generate workout')
  expect(button('Start workout')).toBeUndefined()
  expect(sheet.textContent).not.toContain('Prescription expired.')
})

it('saves recovery in Adaptive workout even when the workout duration is invalid', () => {
  seed({ check: false })
  useStore.getState().update(s => { s.fitnessCoachEvents = s.fitnessCoachEvents.filter(e => e.kind !== 'prescription') })
  mount()
  click('Start adaptive workout')
  choose('Pain (0–10)', '4')
  choose('Swelling', 'same')
  click('Custom')
  const input = host.querySelector('[data-adaptive-workout] input[type="number"]')
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '0')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(button('Generate workout').disabled).toBe(true)
  click('Save')
  expect(host.querySelector('[data-adaptive-workout]').textContent).toContain('Pain 4/10')
  expect(host.textContent).not.toContain('clinician confirmation')
  expect(button('Start workout')).toBeUndefined()
  act(() => useUI.getState().closeAll())
  click('Start adaptive workout')
  expect(host.querySelector('[data-adaptive-workout]').textContent).toContain('Pain 4/10')
  expect(useStore.getState().S.active).toBeNull()
})

it('retains a new recovery check-in without claiming freshness or starting an unprescribed workout', () => {
  seed({ check: false })
  useStore.getState().update(s => {
    s.fitnessCoachEvents = s.fitnessCoachEvents.filter(event => event.kind !== 'prescription')
    observation(s, Date.now() - 86400000)
  })
  mount()
  click('Start adaptive workout')
  click('Update check-in')
  choose('Pain (0–10)', '3')
  choose('Swelling', 'less')
  click('60 min')
  click('Generate workout')
  expect(host.textContent).toContain('Pain 3/10')
  expect(host.textContent).not.toContain('The previous check-in is out of date.')
  expect(host.textContent).toContain('No current prescription is available.')
  expect(button('Start workout')).toBeUndefined()
  expect(useStore.getState().S.active).toBeNull()
  act(() => useUI.getState().closeAll())
  click('Start adaptive workout')
  expect(host.querySelector('[data-adaptive-workout]').textContent).toContain('Pain 3/10')
  expect(button('Update check-in')).toBeTruthy()
  expect(button('Start workout')).toBeUndefined()
  expect(host.querySelector('[data-adaptive-workout]').textContent).toContain('No current prescription is available.')
  click('Generate workout')
  act(() => useStore.getState().update(s => recordCoachEvent(s, {
    kind: 'prescription', id: 'reviewed', at: Date.now(), value: {
      validUntil: Date.now() + 60000, maxCheckInAgeMs: 60000,
      exercises: { '0025': { maxKg: 100, maxRows: 8, maxReps: 20 } },
    },
  })))
  expect(host.querySelector('[data-adaptive-workout]').textContent).not.toContain('No current prescription is available.')
  click('Generate workout')
  expect(button('Start workout')).toBeTruthy()
})

it('remembers a selected time and gives recovery feedback for a stale check-in', () => {
  seed({ check: false })
  useStore.getState().update(s => observation(s, Date.now() - 120000))
  mount()
  click('Start adaptive workout')
  expect(host.textContent).toContain('out of date')
  click('15 min')
  click('Generate workout')
  expect(host.textContent).toContain('Update your check-in')
  expect(localStorage.getItem('gym_adaptive_minutes')).toBe('15')
  expect(button('Start workout')).toBeUndefined()
})

it('replaces a genuinely stale check-in and previews a currently prescribed workout', () => {
  seed({ check: false })
  useStore.getState().update(s => observation(s, Date.now() - 120000))
  mount()
  click('Start adaptive workout')
  expect(host.textContent).toContain('The previous check-in is out of date.')
  choose('Pain (0–10)', '2')
  choose('Swelling', 'same')
  click('60 min')
  click('Generate workout')
  expect(host.textContent).toContain('Recovery check-in current')
  expect(host.textContent).not.toContain('The previous check-in is out of date.')
  expect(button('Start workout')).toBeTruthy()
})

it('regenerates with a custom time and rejects a preview if the unit changes', () => {
  seed()
  mount()
  click('Start adaptive workout')
  click('Custom')
  const input = host.querySelector('[data-adaptive-workout] input')
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '1')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  click('Generate workout')
  expect(button('Start workout')).toBeUndefined()
  click('15 min')
  click('Generate workout')
  expect(host.querySelector('[data-adaptive-preview]')).toBeTruthy()
  act(() => useStore.getState().update(s => { s.unit = 'lb' }))
  click('Start workout')
  expect(host.textContent).toContain('Generate a new preview')
  expect(useStore.getState().S.active).toBeNull()
})

it('previews and launches the same reduced working loads from a new check-in', () => {
  seed({ check: false })
  useStore.getState().update(s => {
    const at = Date.now()
    const value = s.fitnessCoachEvents.find(event => event.kind === 'prescription').value
    recordCoachEvent(s, { kind: 'prescription', id: 'reduce', at, value: {
      ...value, exercises: { '0025': { maxKg: 100, maxRows: 8, maxReps: 20, allowProgression: true,
        response: { minPain: 4, action: 'reduce', maxKg: 25 } } },
    } })
    const start = at - 17 * 86400000
    const day = new Date(start).toISOString().slice(0, 10)
    s.workouts = [{ id: 'older', d: day, start, end: start + 60_000, entries: [
      { id: '0025', target: { mode: 'reps', sets: 3, reps: 8 },
        sets: Array.from({ length: 3 }, () => ({ r: 8, w: 60, done: true })) },
    ] }]
  })
  mount()
  click('Start adaptive workout')
  choose('Pain (0–10)', '5')
  choose('Swelling', 'same')
  click('Generate workout')
  const preview = host.querySelector('[data-coach-exercise="0025"]')
  expect(preview.textContent).toContain('25')
  expect(host.textContent).toContain('Prescription reduced for this check-in')
  click('Start workout')
  const [entry] = useStore.getState().S.active.entries
  expect(entry.noProg).toBe(true)
  expect(entry.sets.map(set => set.w)).toEqual([25, 25, 25])
})

it('opens a local adaptation from native Workout and finishes under the original workout ID', () => {
  seed()
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  mount(true)
  click('Start adaptive workout')
  click('Generate workout')
  click('Start workout')
  const id = useStore.getState().S.active.id
  act(() => useStore.getState().update(s => {
    Object.assign(s.active.entries[0].sets[0], { r: 6, w: 20, done: true, rir: 2 })
  }))
  const logged = useStore.getState().S.active.entries[0].sets[0]
  act(() => host.querySelector('[aria-label="Workout options"]').click())
  act(() => [...host.querySelectorAll('.menu-item')].find(item => item.textContent === 'Adapt remaining workout').click())
  click('Review changes')
  click('Apply changes')
  expect(useStore.getState().S.active.entries[0].sets).toEqual([logged])
  act(() => finishWorkoutNow())
  expect(useStore.getState().S.workouts).toHaveLength(1)
  expect(useStore.getState().S.workouts[0]).toMatchObject({ id, entries: [{ sets: [logged] }] })
  expect(fetch).not.toHaveBeenCalled()
})

it('blocks native prescription edits past the cap and keeps an actual outside it out of progression', () => {
  seed()
  useStore.getState().update(s => {
    const at = Date.now()
    const p = s.fitnessCoachEvents.find(event => event.kind === 'prescription').value
    recordCoachEvent(s, { kind: 'prescription', id: 'cap', at, value: {
      ...p, exercises: Object.fromEntries(Object.entries(p.exercises)
        .map(([id, limits]) => [id, { ...limits, allowProgression: true, maxKg: 25 }])),
    } })
  })
  mount(true)
  click('Start adaptive workout')
  click('Generate workout')
  click('Start workout')
  const store = useStore.getState()
  const original = store.S.active.entries[0].sets
  act(() => {
    expect(store.update(s => { s.active.entries[0].sets[0].w = 40 })).toBe(false)
    expect(store.update(s => { s.active.entries[0].sets.push({ r: 8, w: 20 }) })).toBe(false)
    expect(store.update(s => { s.active.entries[0].sets[0].failure = true })).toBe(false)
  })
  expect(useStore.getState().S.active.entries[0].sets).toEqual(original)
  act(() => {
    store.update(s => { s.active.entries[0].sets[0].done = true })
    store.update(s => { s.active.entries[0].sets[0].w = 40 })
    finishWorkoutNow()
  })
  expect(useStore.getState().S.workouts[0].entries[0]).toMatchObject({
    noProg: true, sets: [{ ...original[0], w: 40, done: true }, ...original.slice(1)],
  })
})

it('shows due and deferred rehabilitation in native previews and retains a partial dose offline', () => {
  seed()
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  useStore.getState().update(s => {
    const at = Date.now()
    const { value } = s.fitnessCoachEvents.find(event => event.id === 'p')
    recordCoachEvent(s, { kind: 'prescription', id: 'synthetic-schedule', at, value: {
      ...value, validUntil: at + 3600000,
      exercises: { ...value.exercises, '0025': { ...value.exercises['0025'], minWorkRows: 2,
        rehab: { startsAt: at - 3600000, intervalHours: 24, windowHours: 3, reps: 8 } } },
    } })
  })
  mount(true)
  click('Start adaptive workout')
  click('Custom')
  const input = host.querySelector('[data-adaptive-workout] input')
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '1')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  click('Generate workout')
  expect(host.textContent).toContain('Due dose deferred')
  expect(button('Start workout')).toBeUndefined()
  click('15 min')
  click('Generate workout')
  expect(host.textContent).toContain('Due dose planned')
  click('Start workout')
  act(() => {
    useStore.getState().update(s => {
      s.active.entries[0].sets[0].done = true
      s.active.entries[0].sets[0].at = Date.now()
    })
    finishWorkoutNow()
    useUI.getState().closeAll()
  })
  click('Start adaptive workout')
  click('Generate workout')
  expect(host.textContent).toContain('Partially completed (1/2 work sets)')
  expect(host.textContent).toContain('with your clinician before rescheduling')
  expect(fetch).not.toHaveBeenCalled()
})

it('previews native time and records a measured short hold offline without completing its rehab dose', () => {
  seed()
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  useStore.getState().update(s => {
    const at = Date.now()
    recordCoachEvent(s, { kind: 'prescription', id: 'timed-approval', at, value: {
      validUntil: at + 3600000, exercises: { '0025': {
        mode: 'time', maxKg: 0, maxRows: 2, maxSeconds: 40, minWorkRows: 2,
        rehab: { startsAt: at - 3600000, intervalHours: 24, windowHours: 4, sec: 25 },
      } },
    } })
  })
  mount(true)
  click('Start adaptive workout')
  click('Generate workout')
  expect(host.querySelector('[data-adaptive-preview]').textContent).toContain('0:25')
  click('Start workout')
  const id = useStore.getState().S.active.id
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
  act(() => host.querySelector('button.setgo').click())
  clock.mockReturnValue(Date.now() + 20000)
  act(() => useUI.getState().finishWorkEarly())
  expect(useStore.getState().S.active.entries[0].sets[0]).toMatchObject({ sec: 20, done: true })
  act(() => host.querySelector('[aria-label="Workout options"]').click())
  act(() => [...host.querySelectorAll('.menu-item')].find(item => item.textContent === 'Adapt remaining workout').click())
  click('Review changes')
  expect(host.textContent).toContain('0/2 work sets')
  click('Apply changes')
  act(() => finishWorkoutNow())
  expect(useStore.getState().S.workouts[0]).toMatchObject({ id, entries: [{ sets: [{ sec: 20, done: true }] }] })
  expect(fetch).not.toHaveBeenCalled()
})

it('logs a brief physical work activity offline and uses it during the next adaptive preview', () => {
  seed()
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  mount()
  click('Choose a different workout')
  act(() => [...host.querySelectorAll('.start-log .lrow-t')].find(el => el.textContent === 'Log an activity')
    .closest('button').click())
  click('Physical work')
  click('Save')
  expect(activitiesOf(useStore.getState().S)).toEqual([
    expect.objectContaining({ sport: 'work', min: null, src: 'manual', capturedVia: 'sheet' }),
  ])
  click('Start adaptive workout')
  click('Generate workout')
  expect(host.textContent).toContain('Progression paused after recent activity.')
  expect(button('Start workout')).toBeTruthy()
  expect(fetch).not.toHaveBeenCalled()
})

it('imports the Android acceptance backup and launches its protected workout offline', async () => {
  let now = Date.parse('2027-01-12T12:00:00Z')
  vi.spyOn(Date, 'now').mockImplementation(() => now++)
  const { readBackupFile } = await import('../lib/backup-media.js')
  const { default: backup } = await import('../../../docs/fitness-coach/android-acceptance-backup.json')
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  const store = useStore.getState()
  useStore.setState({ S: structuredClone(DEF), user: null, ready: false })
  const { state } = await readBackupFile(new File([JSON.stringify(backup)], 'acceptance.json'))
  store.importBackup(state)
  mount(true)
  click('Start adaptive workout')
  choose('Pain (0–10)', '2')
  choose('Swelling', 'same')
  click('60 min')
  click('Generate workout')
  const previewIds = () => [...host.querySelectorAll('[data-coach-exercise]')].map(el => el.dataset.coachExercise)
  expect(previewIds()).toEqual(expect.arrayContaining(['test-knee', '0025', '0009', 'test-calf', 'test-ankle', 'test-hop']))
  expect(previewIds()).not.toContain('test-jump-blocked')
  click('Update check-in')
  choose('Pain (0–10)', '5')
  choose('Swelling', 'more')
  click('Generate workout')
  expect(previewIds()).toEqual(expect.arrayContaining(['0025', '0009', 'test-ankle']))
  for (const id of ['test-knee', 'test-calf', 'test-hop', 'test-jump-blocked']) {
    expect(previewIds()).not.toContain(id)
  }
  click('Start workout')
  expect(useStore.getState().S.active.entries).toHaveLength(3)
  expect(fetch).not.toHaveBeenCalled()
})

const programmeField = (label, index = 0) => [...host.querySelectorAll('.programme-editor label')]
  .filter(el => el.firstChild?.textContent.trim() === label || el.textContent.trim() === label)[index]?.querySelector('input,select,textarea')

function enterProgrammeField(label, value, index = 0) {
  const node = programmeField(label, index)
  expect(node, label).toBeTruthy()
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value)
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}

it('records first clinician-confirmed exercise bounds through programme review and starts the due dose', () => {
  const now = Date.parse('2027-02-01T12:00:00Z')
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  const profile = structuredClone(DEF)
  profile.weighIn = false
  profile.routines = [{ id: 'synthetic-level-1', name: 'Level 1 Daily', prog: 'off',
    ex: [{ id: '0025', sets: 2, reps: 5, weight: 10, mode: 'reps' }] }]
  useStore.setState({ S: profile, user: { id: 'synthetic-owner' }, ready: false })
  mount()
  act(() => useUI.getState().openSheet(close => <ProgrammeEditor close={close} />))
  click('Link existing level routines')
  enterProgrammeField('Clinician instruction source', 'Synthetic written directions')
  enterProgrammeField('Programme time zone', 'UTC')
  enterProgrammeField('Effective date', '2027-02-01')
  enterProgrammeField('Cadence', 'daily')
  enterProgrammeField('Independent anchor', '2027-02-01')
  act(() => programmeField('Active stage').click())
  act(() => programmeField('Dose confirmed').click())
  act(() => programmeField('Clinician approves this exact dose and all limits are represented').click())
  act(() => programmeField('Hold programme').click())
  click('Preview programme')
  click('Confirm programme')
  expect(readCoachProfile(useStore.getState().S, now).programme.status).toBe('held')
  clock.mockReturnValue(now + 500)
  act(() => useUI.getState().openSheet(close => <ProgrammeEditor close={close} />))
  enterProgrammeField('Valid until (UTC date)', '2027-03-01')
  enterProgrammeField('Expiry time (UTC, defaults to midnight)', '15:30')
  enterProgrammeField('Confirmed recovery freshness (hours, blank if unknown)', '12')
  click('Preview programme')
  expect(button('Confirm programme'), host.querySelector('.programme-editor [role="alert"]')?.textContent).toBeTruthy()
  click('Confirm programme')
  expect(host.querySelector('.programme-editor [role="alert"]')?.textContent).toBeUndefined()
  const saved = readCoachProfile(useStore.getState().S, now)
  expect(saved.programme.stage.label).toBe('Level 1')
  expect(saved.prescription.programme.source).toBe('Synthetic written directions')
  expect(saved.prescription.validUntil).toBe(Date.parse('2027-03-01T15:30:00Z'))
  expect(readCoachProfile(useStore.getState().S, saved.prescription.validUntil).programme.status).toBe('expired')
  expect(saved.programme.occurrences[0].block.routineId).toBe('synthetic-level-1')
  click('Start adaptive workout')
  click('Generate workout')
  expect(button('Start workout')).toBeUndefined()
  clock.mockReturnValue(now + 1000)
  click('Update check-in')
  choose('Pain (0–10)', '0')
  choose('Swelling', 'same')
  click('30 min')
  click('Generate workout')
  expect(button('Start workout'), host.querySelector('[data-adaptive-workout]').textContent).toBeTruthy()
  click('Start workout')
  expect(useStore.getState().S.active.entries[0]).toMatchObject({
    id: '0025', sets: expect.arrayContaining([expect.objectContaining({ r: 5, w: 10 })]),
  })
})

it('requires clinician authority before first activation of Level 2 and retains the documented decision', () => {
  const now = Date.parse('2027-02-01T12:00:00Z')
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  const profile = structuredClone(DEF)
  profile.routines = [{ id: 'synthetic-later', name: 'Level 2 Daily', prog: 'off',
    ex: [{ id: '0025', sets: 2, reps: 5, weight: 10 }] }]
  useStore.setState({ S: profile, user: { id: 'synthetic-owner' }, ready: false })
  mount()
  const open = () => act(() => useUI.getState().openSheet(close => <ProgrammeEditor close={close} />))
  open()
  click('Link existing level routines')
  enterProgrammeField('Clinician instruction source', 'Synthetic instructions')
  enterProgrammeField('Effective date', '2027-02-01')
  act(() => programmeField('Active stage').click())
  act(() => programmeField('Hold programme').click())
  click('Preview programme')
  expect(button('Confirm programme')).toBeUndefined()
  act(() => programmeField('Hold programme').click())
  click('Preview programme')
  click('Confirm programme')
  clock.mockReturnValue(now + 500)
  open()
  act(() => programmeField('Clinician confirms no expiry').click())
  act(() => programmeField('Hold programme').click())
  click('Preview programme')
  expect(button('Confirm programme')).toBeUndefined()
  enterProgrammeField('Completed criteria and clinician authority for stage change', 'Synthetic criteria completed and clinician approved Level 2.')
  click('Preview programme')
  expect(button('Confirm programme')).toBeUndefined()
  act(() => programmeField('Clinician authorised this stage').click())
  click('Preview programme')
  click('Confirm programme')
  expect(readCoachProfile(useStore.getState().S, now + 500).programme).toMatchObject({ status: 'active', stage: { label: 'Level 2' } })
  open()
  expect(programmeField('Completed criteria and clinician authority for stage change')).toBeUndefined()
  click('Preview programme')
  expect(button('Confirm programme')).toBeTruthy()
})

it('saves five linked stage routines with unresolved dates and as-tolerated cycling, then reopens the same links', () => {
  const now = Date.parse('2027-02-01T12:00:00Z')
  vi.spyOn(Date, 'now').mockReturnValue(now)
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  const profile = structuredClone(DEF)
  const names = ['Level 1 Daily', 'Level 2 Daily', 'Level 2 Alternate', 'Level 3 Daily', 'Level 3 Alternate', 'Level 3 reference']
  profile.routines = names.map((name, i) => ({ id: 'synthetic-' + i, name, prog: 'off',
    ex: [{ id: '0025', sets: 2, reps: 10, weight: 10, side: true, repHold: 4 }] }))
  useStore.setState({ S: profile, user: { id: 'synthetic-owner' }, ready: false })
  mount()
  act(() => useUI.getState().openSheet(close => <ProgrammeEditor close={close} />))
  click('Link existing level routines')
  enterProgrammeField('Clinician instruction source', 'Synthetic written directions')
  enterProgrammeField('Review date (if supplied)', '2027-02-08')
  act(() => programmeField('Active stage').click())
  const level3 = [...host.querySelectorAll('.programme-editor details')].find(el => el.firstChild.textContent.startsWith('Level 3 ·'))
  act(() => [...level3.querySelectorAll('button')].find(el => el.textContent === 'Add block').click())
  enterProgrammeField('Block name', 'Cycle as tolerated', 5)
  enterProgrammeField('Routine or activity', 'cycling', 5)
  enterProgrammeField('Cadence', 'alternate', 5)
  enterProgrammeField('Independent anchor', '2027-02-02', 5)
  act(() => programmeField('Cycling as tolerated').click())
  click('Preview programme')
  expect(button('Confirm programme')).toBeTruthy()
  click('Confirm programme')
  const saved = readCoachProfile(useStore.getState().S, now)
  expect(saved.prescription.validUntil).toBeNull()
  expect(saved.programme).toMatchObject({ status: 'held', stage: { label: 'Level 1' }, reviewOn: '2027-02-08' })
  const blocks = saved.prescription.programme.stages.flatMap(stage => stage.blocks)
  expect(blocks.filter(block => block.routineId).map(block => block.routineId)).toEqual(names.slice(0, 5).map((_, i) => 'synthetic-' + i))
  expect(blocks[5]).toMatchObject({ sport: 'cycling', asTolerated: true, dose: null, anchor: '2027-02-02' })
  act(() => useUI.getState().openSheet(close => <ProgrammeEditor close={close} />))
  expect(button('Link existing level routines')).toBeUndefined()
  expect(programmeField('Routine or activity', 5)?.value).toBe('cycling')
  click('Preview programme')
  click('Confirm programme')
  expect(readCoachProfile(useStore.getState().S, now).programme.activationId).toBe(saved.programme.activationId)
  expect(readCoachProfile(useStore.getState().S, now).prescriptionRevisions).toEqual(saved.prescriptionRevisions)
  expect(readCoachProfile(useStore.getState().S, now + 8 * 86400000).programme.stage.label).toBe('Level 1')
  expect(useStore.getState().S.routines).toHaveLength(6)
})

it('prepares held level links from existing routines and preserves their original targets until clinician confirmation', () => {
  seed({ check: false })
  const routines = [
    { id: 'existing-1', name: 'Level 1 synthetic', prog: 'off', note: 'Synthetic routine note', ex: [{ id: '0025', sets: 2, reps: 7, weight: 12, mode: 'reps' }] },
    { id: 'existing-2', name: 'Level 2 Daily', prog: 'off', ex: [{ id: '0025', sets: 3, reps: 6, weight: 10, mode: 'reps', repHold: 4, side: true }] },
    { id: 'existing-3', name: 'Level 3 Alternate days', prog: 'off', ex: [{ id: '0025', sets: 3, reps: 8, weight: 20, mode: 'reps' }] },
  ]
  useStore.getState().update(s => {
    s.fitnessCoachEvents = s.fitnessCoachEvents.filter(e => e.kind !== 'prescription')
    s.routines = structuredClone(routines)
    s.routines.unshift({ id: 'reference-3', name: 'Level 3 (reference)', prog: 'off', ex: [{ id: '0025', sets: 2, reps: 5 }] })
  })
  act(() => useStore.setState({ user: { id: 'synthetic', name: 'Synthetic' } }))
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  mount()
  act(() => useUI.getState().openSheet(close => <ProgrammeEditor close={close} />))
  click('Link existing level routines')
  const fields = label => [...host.querySelectorAll('label')].filter(el => el.firstChild?.textContent.trim() === label || el.textContent.trim() === label).map(el => el.querySelector('input,select'))
  expect(fields('Routine or activity').map(el => el.value)).toEqual(routines.map(r => r.id))
  expect([...fields('Routine or activity')[1].options].some(option => option.value === 'reference-3' || option.value === 'existing-3')).toBe(false)
  expect(fields('Cadence').map(el => el.value)).toEqual(['', '', ''])
  expect(fields('Independent anchor').map(el => el.value)).toEqual(['', '', ''])
  expect(fields('Active stage').every(el => !el.checked)).toBe(true)
  expect(fields('Dose confirmed').every(el => !el.checked)).toBe(true)
  expect(fields('Dose confirmed')[1].disabled).toBe(false)
  act(() => fields('Dose confirmed')[1].click())
  expect(fields('Reps per side')[0].value).toBe('3')
  expect(fields('Hold each rep (s)')[0].value).toBe('4')
  act(() => fields('Dose confirmed')[0].click())
  expect(fields('Work rows')[0].value).toBe('2')
  expect(fields('Reps')[0].value).toBe('7')
  expect(fields('Load (kg)')[0].value).toBe('12')
  expect(host.textContent).toContain('Synthetic routine note')
  expect(host.textContent).toContain('hold 4 s')
  click('Preview programme')
  expect(button('Confirm programme')).toBeUndefined()
  expect(useStore.getState().S.fitnessCoachEvents.some(e => e.kind === 'prescription')).toBe(false)
  expect(useStore.getState().S.routines.filter(r => r.id !== 'reference-3').map(r => ({ id: r.id, ex: r.ex }))).toEqual(routines.map(r => ({ id: r.id, ex: r.ex })))
})

it('leaves an ambiguous level cadence routine unlinked for clinical review', () => {
  seed({ check: false })
  useStore.getState().update(s => {
    s.fitnessCoachEvents = s.fitnessCoachEvents.filter(e => e.kind !== 'prescription')
    s.routines = [{ id: 'first', name: 'Level 1 Daily', prog: 'off', ex: [{ id: '0025', sets: 2, reps: 5, weight: 0 }] },
      { id: 'ambiguous', name: 'Level 2 Daily Alternate', prog: 'off', ex: [{ id: '0025', sets: 2, reps: 5, weight: 0 }] }]
  })
  act(() => useStore.setState({ user: { id: 'synthetic', name: 'Synthetic' } }))
  mount()
  act(() => useUI.getState().openSheet(close => <ProgrammeEditor close={close} />))
  click('Link existing level routines')
  const links = [...host.querySelectorAll('label')].filter(el => el.firstChild?.textContent.trim() === 'Routine or activity').map(el => el.querySelector('select').value)
  expect(links).toEqual(['first', '', ''])
  const today = todayISO()
  enterProgrammeField('Clinician instruction source', 'Synthetic directions')
  enterProgrammeField('Effective date', today)
  enterProgrammeField('Cadence', 'daily')
  enterProgrammeField('Independent anchor', today)
  act(() => programmeField('Active stage').click())
  act(() => programmeField('Dose confirmed').click())
  act(() => programmeField('Clinician approves this exact dose and all limits are represented').click())
  act(() => programmeField('Clinician confirms no expiry').click())
  act(() => programmeField('Hold programme').click())
  click('Preview programme')
  expect(button('Confirm programme')).toBeTruthy()
  click('Confirm programme')
  const saved = readCoachProfile(useStore.getState().S, Date.now())
  expect(saved.programme.occurrences).toMatchObject([{ status: 'due', block: { routineId: 'first' } }])
  expect(saved.prescription.programme.stages[1].blocks).toMatchObject([{ unresolved: true, dose: null }, { unresolved: true, dose: null }])
})

it.each([false, true])('signed-in owner can preview and confirm a held programme with open-ended validity (%s)', openEnded => {
  seed()
  act(() => useStore.setState({ user: { id: 'synthetic', name: 'Synthetic' } }))
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  mount()
  act(() => useUI.getState().openSheet(close => <ProgrammeEditor close={close} />))
  const field = (label, value) => {
    const node = [...host.querySelectorAll('label')].find(el => el.firstChild?.textContent.trim() === label)?.querySelector('input,select')
    expect(node).toBeTruthy()
    act(() => {
      const proto = node.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(node, value)
      node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
    })
  }
  field('Clinician instruction source', 'Synthetic reviewed instructions')
  const day = new Date().toISOString().slice(0, 10)
  field('Effective date', day)
  field('Independent anchor', day)
  if (openEnded) {
    field('Valid until (UTC date)', '')
  } else field('Valid until (UTC date)', '2099-01-01')
  field('Stage name', 'Synthetic Stage')
  act(() => programmeField('Active stage').click())
  field('Block name', 'Synthetic Cycle')
  field('Routine or activity', 'cycling')
  if (openEnded) {
    click('Preview programme')
    expect(host.textContent).toContain('Validity unknown')
    expect(button('Confirm programme')).toBeTruthy()
    const confirmation = [...host.querySelectorAll('label')].find(el => el.textContent.trim() === 'Clinician confirms no expiry')?.querySelector('input')
    expect(confirmation).toBeTruthy()
    act(() => confirmation.click())
  }
  click('Preview programme')
  expect(host.textContent).toContain('Synthetic Stage')
  click('Confirm programme')
  expect(host.textContent).toContain('Synthetic Cycle · Held (dose unconfirmed)')
  const events = useStore.getState().S.fitnessCoachEvents
  const programme = events.find(e => e.value?.programme)
  expect(programme.value.exercises).toEqual({})
  expect(programme.value.programme.source).toBe('Synthetic reviewed instructions')
  expect(programme.value.validUntil).toBe(openEnded ? null : Date.parse('2099-01-01T00:00:00Z'))
  expect(programme.value.openEnded === true).toBe(openEnded)
  expect(programme.value.priorOpenEnded === true).toBe(false)
  const prior = events.find(e => e.id === 'p').value
  expect(programme.value.priorLimits).toEqual(prior.exercises)
  expect(programme.value.priorValidUntil).toBe(prior.validUntil)
  act(() => useUI.getState().openSheet(close => <ProgrammeEditor close={close} />))
  field('Stage name', 'Synthetic Stage revised')
  click('Preview programme')
  click('Confirm programme')
  expect(host.textContent).toContain('Synthetic Stage revised')
  const revised = useStore.getState().S.fitnessCoachEvents.find(e => e.value?.programme?.stages[0].label === 'Synthetic Stage revised')
  expect(revised.parents).toEqual([programme.id])
  expect(revised.value.programme.activationId).toBe(programme.value.programme.activationId)
  expect(revised.value.validUntil).toBe(programme.value.validUntil)
  expect(revised.value.openEnded === true).toBe(openEnded)
})

it('renders the clinical setup fields in the selected locale', async () => {
  seed({ check: false })
  mount()
  await act(async () => setLang('fr'))
  try {
    act(() => useUI.getState().openSheet(close => <ProgrammeEditor close={close} />))
    expect(programmeField('Date de réévaluation (si communiquée)')).toBeTruthy()
    expect(programmeField('Consignes et conditions du professionnel de santé')).toBeTruthy()
  } finally {
    await act(async () => setLang('en'))
  }
})

it('shows expired inherited exercise approval in review and holds the same block after saving', () => {
  const now = Date.parse('2027-02-01T12:00:00Z')
  vi.spyOn(Date, 'now').mockReturnValue(now)
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  const profile = structuredClone(DEF)
  profile.routines = [{ id: 'synthetic-first', name: 'Level 1 Daily', prog: 'off',
    ex: [{ id: '0025', sets: 2, reps: 5, weight: 10 }] }]
  recordCoachEvent(profile, { kind: 'prescription', id: 'expired-bounds', at: now - 1000,
    value: { validUntil: now - 500, exercises: { '0025': { maxKg: 10, maxRows: 2, maxReps: 5 } } } })
  useStore.setState({ S: profile, user: { id: 'synthetic-owner' }, ready: false })
  mount()
  act(() => useUI.getState().openSheet(close => <ProgrammeEditor close={close} />))
  click('Link existing level routines')
  enterProgrammeField('Clinician instruction source', 'Synthetic directions')
  enterProgrammeField('Programme time zone', 'UTC')
  enterProgrammeField('Effective date', '2027-02-01')
  enterProgrammeField('Cadence', 'daily')
  enterProgrammeField('Independent anchor', '2027-02-01')
  enterProgrammeField('Valid until (UTC date)', '2027-03-01')
  act(() => programmeField('Active stage').click())
  act(() => programmeField('Dose confirmed').click())
  act(() => programmeField('Hold programme').click())
  click('Preview programme')
  expect(host.querySelector('.programme-editor [role="status"]').textContent)
    .toContain('Level 1 Daily · Held (inherited clinical approval expired)')
  click('Confirm programme')
  expect(host.textContent).toContain('Level 1 Daily · Held (inherited clinical approval expired)')
})

it('preserves an unknown prior clinical approval window when revising a held programme', () => {
  seed({ check: false })
  useStore.getState().update(s => {
    s.fitnessCoachEvents = s.fitnessCoachEvents.filter(event => event.kind !== 'prescription')
    recordCoachEvent(s, { kind: 'prescription', id: 'first-held', at: Date.now(), value: {
      exercises: {}, validUntil: Date.parse('2099-01-01T00:00:00Z'), maxCheckInAgeMs: 60000,
      priorLimits: {}, priorValidUntil: null, priorMaxCheckInAgeMs: null,
      programme: { source: 'Synthetic source', timeZone: 'Australia/Melbourne', effectiveOn: '2026-01-01',
        activeStage: 'one', activationId: 'first', hold: true, stages: [{ id: 'one', label: 'Synthetic held stage',
          blocks: [{ id: 'cycle', label: 'Synthetic cycle', cadence: 'daily', anchor: '2026-01-01', sport: 'cycling', dose: null }] }] },
    } })
  })
  act(() => useStore.setState({ user: { id: 'synthetic', name: 'Synthetic' } }))
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  mount()
  act(() => useUI.getState().openSheet(close => <ProgrammeEditor close={close} />))
  click('Preview programme')
  click('Confirm programme')
  const revision = useStore.getState().S.fitnessCoachEvents.find(event => event.parents?.includes('first-held'))
  expect(revision.value.priorValidUntil).toBeNull()
  expect(revision.value.priorMaxCheckInAgeMs).toBeNull()
  expect(revision.value.programme.hold).toBe(true)
})

it('updates the initial preview when travel equipment changes and retains restrictions at launch', () => {
  seed()
  mount()
  click('Start adaptive workout')
  click('Generate workout')
  const bench = host.querySelector('input[aria-label="adjustable bench"]')
  act(() => bench.click())
  expect(button('Start workout')).toBeUndefined()
  click('Generate workout')
  expect([...host.querySelectorAll('[data-coach-exercise]')].map(el => el.dataset.coachExercise)).toEqual(['0025'])
  click('Start workout')
  expect(useStore.getState().S.active.coach.unavailable).toEqual(['adjustable bench'])
})

it('asks for another preview when a new recovery observation arrives with the same planned rows', () => {
  seed()
  mount()
  click('Start adaptive workout')
  click('Generate workout')
  expect(button('Start workout')).toBeTruthy()
  act(() => useStore.getState().update(s => recordCoachEvent(s, {
    id: 'new-observation', kind: 'checkIn', at: Date.now(), value: { pain: 1, swelling: 'same' },
  })))
  click('Start workout')
  expect(host.textContent).toContain('Generate a new preview')
  expect(useStore.getState().S.active).toBeNull()
})

it('launches calendar work offline and displays the completed occurrence with independent cycling due', async () => {
  const { calendarFixture } = await import('../lib/fitness-coach/calendar-rehab.fixture.js')
  const state = { ...structuredClone(DEF), ...calendarFixture(Date.now()), weighIn: false }
  useStore.setState({ S: state, user: null, ready: false })
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  setNav(vi.fn())
  mount(true)
  expect(host.textContent).toContain('Daily · Due')
  click('Start adaptive workout')
  click('Generate workout')
  click('Start workout')
  const active = useStore.getState().S.active
  expect(active.entries[0].target.calendarOccurrence.blockId).toBe('daily')
  act(() => {
    for (let i = 0; i < active.entries[0].sets.length; i++) useStore.getState().update(s => {
      s.active.entries[0].sets[i].done = true
      s.active.entries[0].sets[i].at = Date.now()
    })
  })
  expect(useStore.getState().S.active.entries[0].sets.every(row => row.done)).toBe(true)
  act(() => { finishWorkoutNow(); useUI.getState().closeAll() })
  expect(useStore.getState().S.workouts[0].entries[0].target.calendarOccurrence.blockId).toBe('daily')
  expect(host.textContent).toContain('Daily · Completed')
  expect(host.textContent).toContain('Cycling · Due')
  expect(fetch).not.toHaveBeenCalled()
})

it('shows a daily recommendation and starts after preview when recovery is fresh', () => {
  seed()
  mount()
  expect(host.textContent).toContain('Daily trainer')
  expect(host.textContent).toContain('Pain 2/10')
  click('Start adaptive workout')
  click('Generate workout')
  click('Start workout')
  expect(useStore.getState().S.active?.entries.length).toBeGreaterThan(0)
})

 it('does not offer direct start when recovery is missing or a clinical conflict is unresolved', () => {
  seed({ check: false, conflict: true })
  mount()
  expect(host.textContent).toContain('Recovery check-in needed')
  expect(host.textContent).toContain('Prescriptions disagree')
  expect(button('Start adaptive workout')).toBeTruthy()
  click('Start adaptive workout')
  click('Generate workout')
  expect(button('Start workout')).toBeUndefined()
  expect(button('Choose a different workout')).toBeTruthy()
})
