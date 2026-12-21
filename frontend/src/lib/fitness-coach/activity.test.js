import { expect, it } from 'vitest'
import { activityContext, activityCredit } from './activity.ts'

it('credits a possible duplicate once while retaining reported hard effort and withholding rehabilitation credit', () => {
  const now = new Date('2026-11-02T18:00:00').getTime()
  const d = '2026-11-02'
  const state = { activities: {
    manual: { d, sport: 'ride', min: 35, effort: 'hard', src: 'manual' },
    imported: { d, sport: 'ride', min: 30, src: 'hc', at: now - 3600000 },
  } }
  const goal = { stimulus: 'conditioning', metric: 'duration', windowDays: 7, activity: { sports: ['ride'], minMinutes: 10 } }
  const context = activityContext(state, now)
  expect(context.completed).toHaveLength(1)
  expect(context.holdProgression).toBe(true)
  expect(activityCredit(context, goal, now)).toBe(1800)
  expect(activityCredit(context, { ...goal, stimulus: 'rehab' }, now)).toBe(0)
})
