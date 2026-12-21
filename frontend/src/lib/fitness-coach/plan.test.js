import { expect, it } from 'vitest'
import { goalProgress, planWorkout } from './plan.js'

const now = Date.parse('2026-11-06T12:00:00Z')
const chest = '0025', alternate = '0289'
const state = { unit: 'kg', workouts: [], routines: [], customEx: [], bodyweight: [], startFrom: 'plan' }
const limits = { maxKg: 200, maxReps: 20, maxRows: 8 }
const request = {
  now, day: '2026-11-06', minutes: 8,
  prescription: { validUntil: now + 10000, exercises: { [chest]: limits, [alternate]: limits } },
  goals: [
    { exerciseIds: [chest], muscles: ['chest'], windowDays: 7, target: 1, priority: 2 },
    { exerciseIds: [alternate], muscles: ['chest'], windowDays: 7, target: 1, priority: 1 },
  ],
}
it('uses completed rolling coverage to change the first pick before selection', () => {
  expect(planWorkout(state, request).entries[0].id).toBe(chest)
  const workouts = [{ id: 'old', start: now - 86400000, end: now - 86300000, d: '2026-11-05',
    entries: [{ id: chest, sets: [{ r: 8, w: 20, done: true }] }] }]
  expect(planWorkout({ ...state, workouts }, request).entries[0].id).toBe(alternate)
  expect(planWorkout(state, request)).toEqual(planWorkout(state, request))
})

it('rejects expired approvals and sessions outside their final set bounds', () => {
  expect(planWorkout(state, { ...request, now: request.prescription.validUntil }).entries).toEqual([])
  const exercises = { [chest]: { ...limits, maxRows: 1 } }
  expect(planWorkout(state, { ...request, prescription: { ...request.prescription, exercises } }).entries).toEqual([])
  expect(planWorkout(state, { ...request, minutes: 1 }).entries).toEqual([])
})

it('checks the realized linear increase and the warmup rows against the prescription', () => {
  const workouts = [{ id: 'older', d: '2026-10-20', start: now - 17 * 86400000, end: now - 16 * 86400000,
    entries: [{ id: chest, target: { mode: 'reps', sets: 3, reps: 8 },
      sets: Array.from({ length: 3 }, () => ({ r: 8, w: 60, done: true })) }] }]
  const input = { ...state, workouts, warmupAuto: 'all' }
  const plan = (bounds, patch = {}) => planWorkout({ ...input, ...patch }, {
    ...request, minutes: 30, goals: request.goals.slice(0, 1),
    prescription: { ...request.prescription, exercises: { [chest]: { ...limits, allowProgression: true, ...bounds } } },
  })
  const [entry] = plan({}).entries
  expect(entry.plan.kind).toBe('up')
  expect(entry.sets.filter(row => row.phase === 'warmup').length).toBeGreaterThan(0)
  expect(Math.max(...entry.sets.map(row => row.w))).toBeGreaterThan(60)
  expect(plan({ maxKg: 60 }).entries).toEqual([])
  expect(plan({ maxRows: 3 }).entries).toEqual([])
  expect(plan({ allowProgression: false }).entries[0].plan.kind).toBe('off')
})

const hour = 3600000
const scheduled = {
  ...limits, minWorkRows: 2,
  rehab: { startsAt: now - 3 * hour, intervalHours: 24, windowHours: 6, recoveryHours: 20, reps: 8 },
}
const rehabPlan = (input = state, options = {}, exercises = { [chest]: limits, [alternate]: scheduled }) =>
  planWorkout(input, { ...request, ...options, prescription: { ...request.prescription, validUntil: (options.now ?? now) + hour, exercises } })

it('prioritises due rehab without a goal and flags a dose that cannot fit', () => {
  const proposal = rehabPlan(state, { goals: request.goals.slice(0, 1), minutes: 7 })
  expect(proposal.entries.map(e => e.id)).toEqual([alternate])
  expect(proposal.entries[0].sets.map(row => row.r)).toEqual([8, 8])
  expect(rehabPlan(state, { minutes: 2 }).rehab).toContainEqual(expect.objectContaining({
    id: alternate, status: 'deferred', planned: false,
  }))
})

it('uses only the current window and never makes up missed or partially completed doses', () => {
  const options = { goals: [], now: now + 48 * hour, minutes: 60 }
  const next = rehabPlan(state, options)
  expect(next.entries[0].sets).toHaveLength(2)
  expect(next.rehab.map(slot => slot.status)).toEqual(['missed', 'due'])
  for (const minutes of [15, 30, 45, 60]) {
    const proposal = rehabPlan(state, { ...options, minutes })
    expect(proposal.entries).toEqual(next.entries)
    expect(proposal.minutes).toBe(next.minutes)
  }
  const start = options.now - hour
  const log = sets => ({ ...state, workouts: [{ id: 'actual', d: '2026-11-08', start, end: start + 60000,
    entries: [{ id: alternate, sets }] }] })
  const actual = { r: 8, w: 0, done: true }
  const partial = rehabPlan(log([actual, { ...actual, r: 7 }, { ...actual, done: false }]), options)
  expect(partial.entries).toEqual([])
  expect(partial.rehab.at(-1)).toMatchObject({ status: 'partial', completedRows: 1, planned: false })
  const completed = rehabPlan(log([actual, actual]), options)
  expect(completed.entries).toEqual([])
  expect(completed.rehab.at(-1)).toMatchObject({ status: 'completed', completedRows: 2 })
  const tested = log([actual, actual])
  tested.workouts[0].evidence = { classification: 'test' }
  expect(rehabPlan(tested, options).rehab.at(-1)).toMatchObject({ status: 'due', completedRows: 0 })
  expect(rehabPlan(log([{ done: true }]), options).rehab.at(-1)).toMatchObject({ status: 'partial', completedRows: 0 })
  expect(rehabPlan(state, { ...options, now: now + 4 * hour }).rehab.at(-1).status).toBe('missed')
})

it('defers an open window until recovery from earlier work is complete', () => {
  const start = now - 4 * hour
  const workouts = [{ id: 'outside', start, end: start + 60000,
    entries: [{ id: alternate, sets: [{ r: 1, done: true }] }] }]
  expect(rehabPlan({ ...state, workouts }, { goals: [] }).rehab.at(-1)).toMatchObject({
    status: 'deferred', planned: false,
  })
  expect(rehabPlan(state, { now: now + 3 * hour - 60000, goals: [] }).entries).toEqual([])
})

it('requires every approved member of an explicitly referenced block before the dependent', () => {
  const prescription = { ...request.prescription, validUntil: now + hour,
    exercises: { [chest]: limits, [alternate]: { ...scheduled, afterBlocks: ['primer'] } },
    blocks: { primer: { exercises: [chest] } },
  }
  const input = { ...request, goals: [], minutes: 30, prescription }
  expect(planWorkout(state, input).entries.map(entry => entry.id)).toEqual([chest, alternate])
  const invalid = { ...prescription, blocks: { primer: { exercises: [alternate] } } }
  expect(planWorkout(state, { ...input, prescription: invalid })).toMatchObject({
    reason: 'invalid-rehab-prescription', entries: [],
  })
})

it('applies a named block dependency to every exercise in the dependent block', () => {
  const prescription = { ...request.prescription, validUntil: now + hour,
    exercises: { [chest]: limits, [alternate]: scheduled },
    blocks: { primer: { exercises: [chest] }, rehab: { exercises: [alternate], after: ['primer'] } },
  }
  const proposal = planWorkout(state, { ...request, goals: [], minutes: 30, prescription })
  expect(proposal.entries.map(entry => entry.id)).toEqual([chest, alternate])
})

it('uses actual timed work for a duration goal and honors the timed prescription', () => {
  const id = 'synthetic-balance'
  const input = { ...state, customEx: [{ id, n: 'Synthetic balance', bp: 'quadriceps', eq: 'body weight', hd: true }] }
  const options = { goals: [{ exerciseIds: [id], muscles: ['quadriceps'], metric: 'duration', target: 30, priority: 1, windowDays: 7 }] }
  const bounds = { mode: 'time', maxKg: 0, maxSeconds: 40, maxRows: 3, minWorkRows: 2, sec: 20 }
  expect(rehabPlan(input, options, { [id]: bounds }).entries[0]?.sets.map(row => row.sec)).toEqual([20, 20, 20])
  const start = now - 10000000
  input.workouts = [{ id: 'balance', start, end: start + 60000, entries: [{ id, sets: [
    { sec: 30, done: true }, { sec: 300, done: false },
  ] }] }]
  expect(rehabPlan(input, options, { [id]: bounds }).entries).toEqual([])
})

it.each([
  ['reps', { r: 12 }, 12],
  ['volume', { r: 10, w: 22.0462262185 }, 99],
  ['distance', { min: 5, speed: 12 }, 1000],
  ['bestDistance', { km: 1, min: 5, speed: 12 }, 1000],
])('assesses %s from the native completed row in canonical units', (metric, row, target) => {
  const goal = { ...request.goals[0], metric, target }
  const start = now - hour
  const input = { ...state, unit: 'lb', workouts: [{ id: 'actual', start, end: start + 1,
    entries: [{ id: chest, sets: [{ ...row, done: true }, { ...row, done: false }] }] }] }
  expect(rehabPlan(input, { goals: [goal] }, { [chest]: limits }).reason).toBe('no-approved-deficit')
  expect(rehabPlan({ ...input, workouts: [] }, { goals: [goal] }, { [chest]: limits }).reason).not.toBe('no-approved-deficit')
})

it('plans native cardio and carries with explicit duration, speed and distance caps', () => {
  const cycle = { id: 'synthetic-bike', n: 'Synthetic bike', bp: 'cardio', eq: 'body weight' }
  const carry = { id: 'synthetic-carry', n: 'Synthetic carry', bp: 'quadriceps', eq: 'body weight', ds: true }
  const goals = [cycle, carry].map(ex => ({
    exerciseIds: [ex.id], muscles: [], metric: 'distance', priority: 1, target: 1000, windowDays: 7,
  }))
  const exercises = {
    [cycle.id]: { maxKg: 0, maxRows: 1, maxSeconds: 360, maxSpeed: 12, min: 5, speed: 12, stimulus: 'conditioning' },
    [carry.id]: { maxKg: 0, maxRows: 3, maxMetres: 30, m: 20, stimulus: 'strength' },
  }
  const input = { ...state, customEx: [cycle, carry] }
  const plan = () => rehabPlan(input, { goals, minutes: 30 }, exercises)
  expect(plan().entries.find(e => e.id === cycle.id)?.sets).toEqual([{ min: 5, speed: 12, done: false }])
  expect(plan().entries.find(e => e.id === carry.id)?.sets.map(row => row.m)).toEqual([20, 20, 20])
  exercises[cycle.id].maxSpeed = 11
  expect(plan().entries.map(entry => entry.id)).toEqual([carry.id])
})

it('requires explicit stimulus agreement for credit and keeps distinct approved stimuli in one workout', () => {
  const jump = { id: 'synthetic-jump', n: 'Synthetic squat', bp: 'quadriceps', eq: 'body weight' }
  const mobility = { ...jump, id: 'synthetic-mobility' }
  const goals = [
    { exerciseIds: [jump.id, mobility.id], stimulus: 'plyometric' },
    { exerciseIds: [mobility.id], stimulus: 'mobility' },
  ].map(goal => ({ ...goal, muscles: ['quadriceps'], priority: 1, target: 2, windowDays: 7 }))
  const start = now - hour * 48
  const input = { ...state, customEx: [jump, mobility], workouts: [{ id: 'mobility', start, end: start + 1,
    entries: [{ id: mobility.id, sets: [{ r: 12, done: true }] }] }] }
  const proposal = rehabPlan(input, { goals, minutes: 30 }, {
    [jump.id]: { ...limits, stimulus: 'plyometric' }, [mobility.id]: { ...limits, stimulus: 'mobility' },
  })
  expect(proposal.entries.map(entry => entry.id)).toEqual(expect.arrayContaining([jump.id, mobility.id]))
})

it('budgets the full native distance and per-repetition hold prescriptions', () => {
  const base = { ...request.goals[0], metric: 'reps' }
  const hold = { [chest]: { ...limits, repHold: 10 } }
  expect(rehabPlan(state, { goals: [base], minutes: 6 }, hold).entries).toEqual([])
  expect(rehabPlan(state, { goals: [base], minutes: 15 }, hold).entries[0].target.repHold).toBe(10)
  const cardio = { [chest]: { mode: 'cardio', maxKg: 0, maxRows: 1, maxSeconds: 600, maxSpeed: 12, min: 10, speed: 12 } }
  expect(rehabPlan(state, { goals: [{ ...base, metric: 'distance' }], minutes: 11 }, cardio).entries).toEqual([])
  expect(rehabPlan(state, { goals: [{ ...base, metric: 'distance' }], minutes: 12 }, cardio).minutes).toBe(11.5)
})

it('requires the configured duration and matching recorded stimulus for session credit', () => {
  const id = chest
  const goal = { ...request.goals[0], stimulus: 'balance', qualifyingMetric: 'duration', qualifyingDose: 30 }
  const exercises = { [id]: { mode: 'time', maxKg: 0, maxRows: 3, maxSeconds: 40, sec: 30, stimulus: 'balance' } }
  const start = now - 48 * hour
  const entry = { id, target: { mode: 'time', coachStimulus: 'mobility' }, sets: [{ sec: 30, done: true }] }
  const input = { ...state, workouts: [{ id: 'prior', start, end: start + 60000, entries: [entry] }] }
  const plan = () => rehabPlan(input, { goals: [goal] }, exercises)
  expect(plan().entries[0].target.coachStimulus).toBe('balance')
  entry.target.coachStimulus = 'balance'
  entry.sets[0].sec = 29
  expect(plan().entries).toHaveLength(1)
  entry.sets[0].sec = 30
  expect(plan().entries).toEqual([])
})

it('credits a ride only toward explicitly qualified goals while considering its recovery load once', () => {
  const squat = '0043'
  const squatState = {
    ...state,
    workouts: [{ id: 'old-squat', d: '2026-10-16', start: now - 21 * 86400000, end: now - 21 * 86400000 + hour,
      entries: [{ id: squat, target: { mode: 'reps', sets: 3, reps: 8 },
        sets: Array.from({ length: 3 }, () => ({ r: 8, w: 60, done: true })) }] }],
  }
  const strength = { exerciseIds: [squat], muscles: ['quadriceps'], windowDays: 7, target: 1, priority: 1 }
  const conditioning = { ...strength, stimulus: 'conditioning', activity: { sports: ['ride'], minMinutes: 30, minEffort: 'moderate' } }
  const options = {
    ...request, minutes: 30, goals: [strength, conditioning],
    prescription: { ...request.prescription, exercises: { [squat]: { ...limits, allowProgression: true } } },
  }
  const ride = { d: request.day, at: now - hour, end: now - 60e3, sport: 'ride', min: 59, effort: 'hard' }
  const input = { ...squatState, activities: { ride } }
  expect(planWorkout(squatState, options).entries[0].plan.kind).toBe('up')
  expect(planWorkout(input, { ...options, goals: [conditioning] }).activityCredits).toEqual([1])
  const after = planWorkout(input, options)
  expect(after.activityCredits).toEqual([0, 1])
  expect(after.recentActivity).toBe('hold-progression')
  const excluded = planWorkout({ ...input, activities: { ride: { ...ride, evidence: { classification: 'test' } } } }, options)
  expect(excluded.activityCredits).toBeUndefined()
  expect(excluded.recentActivity).toBeUndefined()
  expect(excluded.entries[0].plan.kind).toBe('up')
  expect(after.entries).toEqual([])
  const work = { d: request.day, sport: 'work', min: null }
  expect(planWorkout({ ...squatState, activities: { work } }, options).entries[0].plan.kind).toBe('off')
  expect(planWorkout({ ...input, activityRecovery: false }, options).entries[0].plan.kind).toBe('up')
  const undosed = planWorkout({ ...input, activities: { ride: { ...ride, min: null, end: undefined, effort: undefined } } }, options)
  expect(undosed.activityCredits).toBeUndefined()
  expect(undosed.entries[0]?.plan.kind).toBe('off')
  expect(planWorkout(input, { ...options, goals: [conditioning, { ...conditioning, metric: 'duration', target: 3540 }] })
    .activityCredits).toEqual([1, 3540])
  expect(planWorkout(input, { ...options, goals: [{ ...strength, stimulus: 'strength', activity: conditioning.activity }] })
    .activityCredits).toBeUndefined()
})

it('plans counterweight assistance only inside explicitly approved bounds', () => {
  const id = '0009'
  const approval = { ...limits, maxKg: 60, minAssistanceKg: 20, assistanceKg: 40, reps: 8, allowProgression: true }
  const plan = (input = state, bounds = approval) => planWorkout(input, {
    ...request, minutes: 30,
    goals: [{ ...request.goals[0], target: 3, exerciseIds: [id] }],
    prescription: { ...request.prescription, exercises: { [id]: bounds } },
  })
  const entry = plan().entries[0]
  expect(entry.sets.filter(row => row.phase !== 'warmup').map(row => row.w)).toEqual([40, 40, 40])
  const history = { ...state, workouts: [{
    id: 'assisted-history', d: '2026-11-03', start: now - 3 * 86400000, end: now - 3 * 86400000 + 600000,
    entries: [{ ...entry, sets: entry.sets.map(row => ({ ...row, done: true })) }],
  }] }
  expect(plan(history).entries[0].sets.some(row => row.w < 40)).toBe(true)
  expect(plan(history, { ...approval, minAssistanceKg: 40 }).entries[0].sets.every(row => row.w >= 40)).toBe(true)
  expect(plan(state, { ...approval, minAssistanceKg: undefined }).entries).toEqual([])
})

it.each([
  ['jumpHeightCm', 'bestJumpHeight', 26],
  ['rangeOfMotionDeg', 'bestRangeOfMotion', 85],
])('tracks measured %s without projecting a made-up result', (measurement, metric, value) => {
  const goal = { ...request.goals[0], metric, target: value + 1, minimum: value + 1 }
  const prescription = { ...request.prescription, exercises: { [chest]: { ...limits, measurement } } }
  const planned = planWorkout(state, { ...request, prescription, goals: [goal], minutes: 20 })
  expect(planned.entries[0].target.measurement).toBe(measurement)
  expect(planned.entries[0].sets.every(row => row[measurement] === undefined)).toBe(true)
  expect(planned.minimumShortfalls).toBe(1)
})

it('uses explicit measurement thresholds to qualify native progression, while retaining measured goal credit', () => {
  const goal = { ...request.goals[0], metric: 'bestJumpHeight', target: 40 }
  const prescription = { ...request.prescription, exercises: {
    [chest]: { ...limits, measurement: 'jumpHeightCm', progressionMinimum: 24, allowProgression: true },
  } }
  const history = height => ({ ...state, workouts: [{
    id: 'test-history', d: '2026-11-03', start: now - 3 * 86400000, end: now - 3 * 86400000 + 60000,
    entries: [{ id: chest, target: { sets: 3, reps: 8, mode: 'reps' },
      sets: Array.from({ length: 3 }, () => ({ r: 8, w: 60, done: true, ...(height == null ? {} : { jumpHeightCm: height }) })) }],
  }] })
  const plan = data => planWorkout(data, { ...request, prescription, goals: [goal], minutes: 30 })
  expect(plan(history(26)).entries[0].plan.kind).toBe('up')
  expect(plan(history()).entries[0].plan.kind).not.toBe('up')
  expect(plan(history(20)).entries[0].plan.kind).not.toBe('up')
  expect(plan(history(42)).entries).toEqual([])
})

it('excludes test records from goal coverage while retaining genuine no-progression actuals', () => {
  const workout = { id: 'old', start: now - hour, end: now - 1000, d: request.day,
    entries: [{ id: chest, noProg: true, sets: [{ r: 8, w: 20, done: true }] }] }
  expect(planWorkout({ ...state, workouts: [workout] }, request).entries[0].id).toBe(alternate)
  const invalid = { ...workout, evidence: { classification: 'test', reason: 'Synthetic trial' } }
  expect(planWorkout({ ...state, workouts: [invalid] }, request).entries[0].id).toBe(chest)
  expect(planWorkout({ ...state, workouts: [{ ...workout, correctionConflict: true }] }, request).entries[0].id).toBe(chest)
})

it('defers unavailable prescribed work and retains an approved equipment-free goal', () => {
  const id = 'synthetic-balance'
  const input = { ...state, customEx: [{ id, n: 'Synthetic balance', bp: 'quadriceps', eq: 'body weight', hd: true }] }
  const goals = [{ exerciseIds: [id], muscles: ['quadriceps'], metric: 'duration', target: 30, priority: 1, windowDays: 7 }]
  const bounds = { mode: 'time', maxKg: 0, maxSeconds: 40, maxRows: 3, minWorkRows: 2, sec: 20 }
  const result = rehabPlan(input, { goals, unavailable: ['barbell', 'dumbbell', 'bench'], minutes: 15 }, { [id]: bounds, [alternate]: scheduled })
  expect(result.entries.map(e => e.id)).toEqual([id])
  expect(result.rehab).toContainEqual(expect.objectContaining({ id: alternate, status: 'deferred', planned: false }))
})

it('uses explicitly linked qualitative opportunities without inventing a target or numerical progress', () => {
  const goal = { label: 'Comfortable movement', metric: 'qualitative', priority: 3,
    exerciseIds: [alternate],
    assessments: [{ text: 'Felt comfortable this week', certainty: 'uncertain' }] }
  const proposal = planWorkout(state, { ...request, goals: [goal] })
  expect(proposal.entries.map(entry => entry.id)).toEqual([alternate])
  const [progress] = goalProgress(state, [goal], request.prescription, now)
  expect(progress).toMatchObject({ assessment: 'manual', assessments: goal.assessments, participation: [] })
  expect(progress).not.toHaveProperty('coverage')
  expect(progress).not.toHaveProperty('target')
})

it('plans approved unilateral measurements and only progresses after both sides meet the confirmed threshold', () => {
  const id = chest
  const goal = { ...request.goals[0], metric: 'bestRangeOfMotion', target: 150 }
  const bounds = { ...limits, mode: 'reps', side: true, reps: 8, measurement: 'rangeOfMotionDeg', progressionMinimum: 80, allowProgression: true }
  const plan = input => rehabPlan(input, { goals: [goal], minutes: 30 }, { [id]: bounds })
  const initial = plan(state).entries[0]
  expect(initial.target).toMatchObject({ side: true, measurement: 'rangeOfMotionDeg' })
  expect(initial.sets[0].sides.L.rangeOfMotionDeg).toBeUndefined()
  const logged = quality => ({ ...state, workouts: [{ id: 'actual', d: '2026-11-05', start: now - hour, end: now - 1,
    entries: [{ ...initial, sets: initial.sets.map(row => ({ ...row, w: 20, done: true,
      sides: { L: { ...row.sides.L, w: 20, done: true, rangeOfMotionDeg: 90 },
        R: { ...row.sides.R, w: 20, done: true, ...(quality == null ? {} : { rangeOfMotionDeg: quality }) } }
    })) }] }] })
  const progress = goalProgress(logged(75), [{ ...goal, ideal: 150 }], { exercises: { [id]: bounds } }, now)
  expect(progress[0].coverage).toBe(90)
  expect(progress[0].measurements).toEqual({ field: 'rangeOfMotionDeg', best: 90, L: 90, R: 75 })
  expect(goalProgress(logged(), [{ ...goal, ideal: 150 }], { exercises: { [id]: bounds } }, now)[0].measurements)
    .toEqual({ field: 'rangeOfMotionDeg', best: 90, L: 90 })
  expect(plan(logged(75)).entries[0].plan.kind).not.toBe('up')
  expect(plan(logged()).entries[0].plan.kind).not.toBe('up')
  expect(plan(logged(85)).entries[0].plan.kind).toBe('up')
})

it.each([
  ['distance', { id: 'synthetic-carry', n: 'Synthetic carry', bp: 'quadriceps', eq: 'body weight', ds: true },
    { maxKg: 0, maxRows: 3, maxMetres: 25, m: 20, progression: { metric: 'distance', increment: 5 } }, 'm', 20, 25],
  ['cardio-duration', { id: 'synthetic-bike', n: 'Synthetic bike', bp: 'cardio', eq: 'body weight' },
    { maxKg: 0, maxRows: 1, maxSeconds: 360, maxSpeed: 12, min: 5, speed: 10, progression: { metric: 'duration', increment: 60 } }, 'min', 5, 6],
  ['cardio-speed', { id: 'synthetic-bike', n: 'Synthetic bike', bp: 'cardio', eq: 'body weight' },
    { maxKg: 0, maxRows: 1, maxSeconds: 360, maxSpeed: 11, min: 5, speed: 10, progression: { metric: 'speed', increment: 1 } }, 'speed', 10, 11],
])('advances %s only on comparable, approved actuals and holds at the clinical cap', (_name, ex, rule, field, baseline, advanced) => {
  const input = { ...state, customEx: [ex] }
  const goals = [{ exerciseIds: [ex.id], muscles: [], metric: 'sessions', priority: 1, target: 100, windowDays: 7 }]
  const plan = (data, limits = { ...rule, allowProgression: true }) =>
    rehabPlan(data, { goals, minutes: 30 }, { [ex.id]: limits }).entries[0]
  const first = plan(input)
  expect(first.sets[0][field]).toBe(baseline)
  expect(first.noProg).toBeUndefined()
  expect(first.target.coachProgression).toEqual(rule.progression)
  const log = (entry, patch = {}) => ({ ...input, workouts: [{ id: 'logged', d: '2026-11-05', start: now - hour, end: now - 1,
    entries: [{ ...entry, sets: entry.sets.map(row => ({ ...row, done: true, ...patch })) }] }] })
  const extra = log(first)
  extra.workouts[0].entries[0].sets.push({ ...first.sets[0], done: true })
  expect(plan(extra).sets[0][field]).toBe(baseline)
  expect(plan(extra).plan.kind).not.toBe('up')
  const second = plan(log(first))
  expect(second.sets[0][field]).toBe(advanced)
  expect(second.plan.kind).toBe('up')
  expect(plan(log(second)).sets[0][field]).toBe(advanced)
  expect(plan(log(first, { [field]: baseline - 1 })).sets[0][field]).toBe(baseline)
  expect(plan(log(first), { ...rule, [field]: baseline - 1, allowProgression: true }).sets[0][field]).toBe(baseline - 1)
  if (first.sets.length > 1) expect(plan(log(first), { ...rule, minWorkRows: 2, allowProgression: true }).sets[0][field]).toBe(baseline)
  expect(plan(log({ ...first, noProg: true })).sets[0][field]).toBe(baseline)
  const invalid = log(first)
  invalid.workouts[0].evidence = { classification: 'test' }
  expect(plan(invalid).sets[0][field]).toBe(baseline)
  const fixed = plan(log(first), { ...rule, progression: undefined, allowProgression: true })
  expect(fixed.noProg).toBe(true)
  expect(fixed.sets[0][field]).toBe(baseline)
  expect(plan(log(first), { ...rule, allowProgression: false })).toMatchObject({ noProg: true, sets: [expect.objectContaining({ [field]: baseline }), ...plan(input, { ...rule, allowProgression: false }).sets.slice(1)] })
})

it('puts prescribed work first when numeric and qualitative goals overlap', () => {
  const squat = '0043'
  const quality = { label: 'Movement confidence', metric: 'qualitative', priority: 100, exerciseIds: [squat] }
  const measured = { ...request.goals[0], exerciseIds: [squat], muscles: ['quadriceps'], priority: 1, target: 3, minimum: 1 }
  const proposal = rehabPlan(state, { goals: [quality, measured], minutes: 30 }, { [squat]: limits, [alternate]: scheduled })
  expect(proposal.entries[0].id).toBe(alternate)
  expect(proposal.entries.filter(entry => entry.id === squat)).toHaveLength(1)
  expect(rehabPlan(state, { goals: [{ label: 'Wellbeing', metric: 'qualitative' }], minutes: 10 }).entries.map(entry => entry.id)).toEqual([alternate])
})

it('keeps uncertain participation and movement observations qualitative', () => {
  const goal = { label: 'Comfortable movement', metric: 'qualitative', exerciseIds: [chest],
    activity: { sports: ['walk'] }, assessments: [{ text: 'Walked at an uncertain time', certainty: 'uncertain' }] }
  const actual = { id: 'quality', d: request.day, start: now - hour, end: now - 1, entries: [{ id: chest,
    sets: [{ done: true, r: 5, movementQuality: 'Comfortable' }] }] }
  const activities = { walk: { d: request.day, sport: 'walk', min: null, src: 'manual' } }
  const progress = goalProgress({ ...state, workouts: [actual], activities }, [goal], request.prescription, now)[0]
  expect(progress).toMatchObject({ assessment: 'manual', assessments: goal.assessments, participation: [
    { id: 'quality', date: request.day, observations: [{ exerciseId: chest, text: 'Comfortable' }] },
    { id: 'walk', date: request.day, sport: 'walk' },
  ] })
  expect(progress).not.toHaveProperty('coverage')
})

it('holds an approved cardio increase when the independent distance cap would be exceeded', () => {
  const id = chest
  const goals = [{ exerciseIds: [id], muscles: [], metric: 'sessions', priority: 1, target: 10, windowDays: 7 }]
  const bounds = { mode: 'cardio', maxKg: 0, maxRows: 1, maxSeconds: 600, maxSpeed: 20, maxMetres: 900,
    min: 5, speed: 10, allowProgression: true, progression: { metric: 'duration', increment: 60 } }
  const plan = input => rehabPlan(input, { goals, minutes: 30 }, { [id]: bounds }).entries[0]
  const first = plan(state)
  const actual = { ...first, sets: first.sets.map(row => ({ ...row, done: true })) }
  expect(plan({ ...state, workouts: [{ id: 'cardio', d: '2026-11-05', start: now - hour, end: now - 1, entries: [actual] }] }).sets[0].min).toBe(5)
})
