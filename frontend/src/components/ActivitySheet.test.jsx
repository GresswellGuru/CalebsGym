// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { bindUI } from './ui.jsx'
import { activitySheet } from './ActivitySheet.jsx'
import { historyRows } from '../views/History.jsx'
import { activityContext } from '../lib/fitness-coach/activity.ts'

bindUI(useUI)
globalThis.IS_REACT_ACT_ENVIRONMENT = true
let host, root
beforeEach(() => {
  useStore.setState({ S: structuredClone(DEF), user: null, ready: false })
  useUI.setState({ sheets: [], toastMsg: '' })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useUI.getState().closeAll() })
const click = label => act(() => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label).click())
function open() {
  activitySheet()
  const sheet = useUI.getState().sheets.at(-1)
  act(() => root.render(sheet.render(() => useUI.getState().closeSheet(sheet.id))))
}

it('records an activity with unknown dates without making up a dated session', () => {
  open()
  click('Skateboarding')
  click('Unknown date')
  click('Save')
  const S = useStore.getState().S
  expect(Object.values(S.activities || {})).toEqual([])
  expect(historyRows(S)).toContainEqual(expect.objectContaining({ range: expect.objectContaining({ sport: 'skateboard', count: 1 }) }))
  const report = historyRows(S).find(row => row.range).range
  expect(report.from).toBeUndefined()
  expect(report.to).toBeUndefined()
  expect(activityContext(S, Date.now()).completed).toEqual([])
})

it('leaves a newer activity correction intact when the edit sheet is stale', () => {
  const now = Date.now()
  act(() => useStore.getState().update(s => { s.activities = { ride: { d: '2026-11-02', sport: 'ride', min: 30, src: 'manual', _ts: now } } }))
  activitySheet({ id: 'ride' })
  const sheet = useUI.getState().sheets.at(-1)
  act(() => root.render(sheet.render(() => useUI.getState().closeSheet(sheet.id))))
  const input = host.querySelector('input[type="number"]')
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '35')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  act(() => useStore.getState().update(s => { s.activities.ride = { ...s.activities.ride, min: 20, _ts: now + 1000 } }))
  click('Save')
  expect(useStore.getState().S.activities.ride.min).toBe(20)
  expect(useUI.getState().sheets).toHaveLength(1)
})
