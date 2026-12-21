import { describe, it, expect } from 'vitest'
import { linkActivityReports, correctActivity } from './activities.js'
import { mergeStates } from './sync-merge.ts'
import {
  readActivity, activitiesOf, withActivity, captureManualActivity, activityTotals, activityStimuli, activityFromHealth, mergeHealthActivities,
  sportOfName, activitiesFromHealthExport, splitSportWorkouts, mergeImportedActivities, isOwnRecord, hkSportName, activityLine,
  activitiesFromStravaExport, isStravaExport, stravaStart,
} from './activities.js'
import { streakInfo } from './streak.ts'
import { fatigueOf } from './recovery.ts'
import { parseImport, mergeImport, parseCSV } from './import-csv.js'

const at = (iso, h = 18) => new Date(`${iso}T${String(h).padStart(2, '0')}:00:00`).getTime()

describe('activities: the stored entry', () => {
  it('reads a clean entry and drops broken ones', () => {
    expect(readActivity({ d: '2026-11-02', sport: 'run', min: 42.4, km: 8.123, src: 'hc' })).toEqual({ d: '2026-11-02', sport: 'run', min: 42, km: 8.12, src: 'hc' })
    expect(readActivity({ d: '2026-11-02', sport: 'quidditch', min: 30 }).sport).toBe('other')
    expect(readActivity({ d: '2026-11-02', sport: 'run', min: 0 })).toBe(null)
    expect(readActivity({ d: 'yesterday', sport: 'run', min: 30 })).toBe(null)
    expect(readActivity({ _ts: 5 })).toBe(null)
  })
  it('a removal is a stamped empty entry, so it syncs and stays gone', () => {
    let map = withActivity({}, 'a1', { d: '2026-11-02', sport: 'football', min: 90 }, 10)
    expect(activitiesOf({ activities: map })).toHaveLength(1)
    map = withActivity(map, 'a1', null, 20)
    expect(map.a1).toEqual({ _ts: 20 })
    expect(activitiesOf({ activities: map })).toEqual([])
  })
  it('adds up a month', () => {
    const S = { activities: {
      a: { d: '2026-10-03', sport: 'run', min: 40, km: 8 }, b: { d: '2026-10-10', sport: 'run', min: 50, km: 10.5 },
      c: { d: '2026-10-10', sport: 'racket', min: 60 }, d: { d: '2026-09-30', sport: 'run', min: 30 },
    } }
    const tot = activityTotals(S, '2026-10-01', '2026-10-31')
    expect(tot).toMatchObject({ n: 3, min: 150, km: 18.5, days: 2 })
    expect(tot.sports[0]).toMatchObject({ sport: 'run', n: 2, min: 90 })
    expect(activityLine({ sport: 'run', min: 42, km: 8.1 })).toBe('Run · {0} min · 8.1 km')
  })
})

describe('activities: the week streak', () => {
  const S = { workouts: [{ id: 'w', d: '2026-10-19', entries: [] }], activities: { a: { d: '2026-10-28', sport: 'football', min: 90 } } }
  it('counts only when the profile opted in', () => {
    expect(streakInfo(S, '2026-10-30').current).toBe(1)
    expect(streakInfo({ ...S, activityStreak: true }, '2026-10-30').current).toBe(2)
  })
  it('a removed activity counts for nothing', () => {
    expect(streakInfo({ ...S, activityStreak: true, activities: { a: { _ts: 3 } } }, '2026-10-30').current).toBe(1)
  })
})

describe('activities: the recovery model', () => {
  it('football tires the legs and leaves the arms alone', () => {
    const now = at('2026-11-02', 21)
    const S = { activities: { a: { d: '2026-11-02', sport: 'football', min: 90, at: at('2026-11-02', 18) } } }
    const f = fatigueOf([], now, { activities: activityStimuli(S, now) })
    expect(f.quadriceps).toBeGreaterThan(0.4)
    expect(f.hamstring).toBeGreaterThan(0.4)
    expect(f.biceps).toBe(0)
    // nothing without activities, and nothing once switched off
    expect(fatigueOf([], now).quadriceps).toBe(0)
    expect(activityStimuli({ ...S, activityRecovery: false }, now)).toEqual([])
  })
  it('fades with time and never counts the future', () => {
    const S = { activities: { a: { d: '2026-11-02', sport: 'run', min: 45, at: at('2026-11-02', 7) } } }
    const soon = at('2026-11-02', 9), later = at('2026-11-05', 9)
    const a = fatigueOf([], soon, { activities: activityStimuli(S, soon) }).calves
    const b = fatigueOf([], later, { activities: activityStimuli(S, later) }).calves
    expect(a).toBeGreaterThan(b)
    expect(activityStimuli(S, at('2026-11-01'))).toEqual([])
  })
})

describe('activities: from the health store', () => {
  const now = at('2026-11-03', 12)
  const rec = { id: 'hc-1', sport: 'run', start: at('2026-11-02', 7), end: at('2026-11-02', 7) + 42 * 60e3, origin: 'com.strava' }
  it('takes a run from Strava, with its day and minutes', () => {
    expect(activityFromHealth(rec, {}, 'hc', now)).toMatchObject({ d: '2026-11-02', sport: 'run', min: 42, src: 'hc' })
  })
  it('skips openGym\'s own, strength, gym cardio, walks, short ones and the future', () => {
    expect(isOwnRecord({ origin: 'ch.duartesantos.opengym' })).toBe(true)
    expect(isOwnRecord({ origin: 'ch.opengym.app.watchkitapp' })).toBe(true)
    expect(isOwnRecord({ clientId: 'opengym-w-1' })).toBe(true)
    expect(activityFromHealth({ ...rec, origin: 'ch.opengym.app' }, {}, 'ah', now)).toBe(null)
    for (const sport of ['strength', 'gym', 'walk']) expect(activityFromHealth({ ...rec, sport }, {}, 'hc', now)).toBe(null)
    expect(activityFromHealth({ ...rec, end: rec.start + 3 * 60e3 }, {}, 'hc', now)).toBe(null)
    expect(activityFromHealth(rec, {}, 'hc', at('2026-11-01'))).toBe(null)
  })
  it('skips one that lies over a workout logged here (the treadmill the watch also saved)', () => {
    const S = { workouts: [{ id: 'w', d: '2026-11-02', start: rec.start - 10 * 60e3, end: rec.end + 5 * 60e3 }] }
    expect(activityFromHealth(rec, S, 'hc', now)).toBe(null)
  })
  it('merges once, and never brings a removed one back', () => {
    const S = {}
    expect(mergeHealthActivities(S, [rec], { src: 'hc', now })).toHaveLength(1)
    expect(mergeHealthActivities(S, [rec], { src: 'hc', now })).toHaveLength(0)
    const id = Object.keys(S.activities)[0]
    S.activities = withActivity(S.activities, id, null, now)
    expect(mergeHealthActivities(S, [rec], { src: 'hc', now })).toHaveLength(0)
    expect(activitiesOf(S)).toEqual([])
  })
})

describe('activities: imports', () => {
  it('names a sport, and leaves gym cardio alone', () => {
    expect(sportOfName('Padel with Tom')).toBe('racket')
    expect(sportOfName('Fußball')).toBe('football')
    expect(sportOfName('Bouldering')).toBe('climb')
    expect(sportOfName('Running')).toBe('run')
    expect(sportOfName('Treadmill run')).toBe(null)
    expect(sportOfName('Rowing machine')).toBe(null)
    expect(sportOfName('Bench Press (Barbell)')).toBe(null)
    expect(hkSportName('HKWorkoutActivityTypeSoccer')).toBe('football')
    expect(hkSportName('HKWorkoutActivityTypeSomethingNew')).toBe('other')
  })
  it('reads the runs and matches of an Apple Health export, and skips openGym, strength and walks', () => {
    const xml = `<?xml version="1.0"?><HealthData>
      <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="42.5" durationUnit="min" totalDistance="8.2" totalDistanceUnit="km" sourceName="Strava" startDate="2026-10-05 07:00:00 +0200" endDate="2026-10-05 07:42:30 +0200"><MetadataEntry key="x" value="y"/></Workout>
      <Workout workoutActivityType="HKWorkoutActivityTypeTennis" duration="1.5" durationUnit="hr" sourceName="Watch" startDate="2026-10-06 18:00:00 +0200" endDate="2026-10-06 19:30:00 +0200"/>
      <Workout workoutActivityType="HKWorkoutActivityTypeTraditionalStrengthTraining" duration="60" durationUnit="min" sourceName="openGym" startDate="2026-10-07 18:00:00 +0200"/>
      <Workout workoutActivityType="HKWorkoutActivityTypeWalking" duration="30" durationUnit="min" sourceName="Watch" startDate="2026-10-08 12:00:00 +0200"/>
      <Workout workoutActivityType="HKWorkoutActivityTypeSoccer" duration="90" durationUnit="min" sourceName="openGym" startDate="2026-10-09 12:00:00 +0200"/>
    </HealthData>`
    const list = activitiesFromHealthExport(xml)
    expect(list.map(a => [a.d, a.sport, a.min, a.km ?? null])).toEqual([['2026-10-05', 'run', 43, 8.2], ['2026-10-06', 'racket', 90, null]])
    // through the import itself: an export with no weigh-in is still something to import
    const parsed = parseImport(xml, { unit: 'kg' })
    expect(parsed.kind).toBe('bodyweight')
    expect(parsed.activities).toHaveLength(2)
    const S = { workouts: [], bodyweight: [], customEx: [], exWeights: {} }
    expect(mergeImport(S, parsed).activities).toBe(2)
    expect(mergeImport(S, parsed).activities).toBe(0)
    expect(activitiesOf(S)).toHaveLength(2)
  })
  it('turns a session that was only sport into an activity and keeps a real workout', () => {
    const nameOf = e => ({ c1: 'Padel', c2: 'Bench Press', c3: 'Football' })[e.id] || ''
    const workouts = [
      { d: '2026-10-01', start: at('2026-10-01'), name: 'Padel night', entries: [{ id: 'c1', sets: [{ min: 75, done: true }] }] },
      { d: '2026-10-02', name: 'Push', entries: [{ id: 'c2', sets: [{ w: 80, r: 5, done: true }] }, { id: 'c1', sets: [{ min: 10, done: true }] }] },
      { d: '2026-10-03', name: 'Imported', entries: [{ id: 'c3', sets: [{ min: 45, done: true }, { min: 45, done: true }] }] },
    ]
    const { workouts: kept, activities } = splitSportWorkouts(workouts, nameOf)
    expect(kept.map(w => w.d)).toEqual(['2026-10-02'])
    expect(activities.map(a => [a.d, a.sport, a.min, a.title])).toEqual([['2026-10-01', 'racket', 75, 'Padel night'], ['2026-10-03', 'football', 90, 'Football']])
    const S = {}
    expect(mergeImportedActivities(S, activities)).toBe(2)
    expect(mergeImportedActivities(S, activities)).toBe(0)
  })
})


// Strava's account archive, activities.csv (#1313, idea by @christophercuongkim).
describe('activities: a Strava archive', () => {
  const HEAD = 'Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Max Heart Rate,Elapsed Time,Distance'
  const rows = text => parseCSV(text)
  const file = (...lines) => rows([HEAD, ...lines].join('\n'))

  it('reads the header, the UTC date and the exact seconds and metres', () => {
    expect(isStravaExport(rows(HEAD)[0])).toBe(true)
    expect(isStravaExport(['Date', 'Exercise'])).toBe(false)
    expect(stravaStart('Nov 14, 2026, 12:39:54 AM')).toBe(Date.UTC(2026, 10, 14, 0, 39, 54))
    expect(stravaStart('Mar 3, 2025, 6:05:00 PM')).toBe(Date.UTC(2025, 2, 3, 18, 5, 0))
    expect(stravaStart('14.11.2026 00:39')).toBeNaN()
    const [a] = activitiesFromStravaExport(file('1,"Nov 14, 2026, 7:00:00 AM",Morning Run,Run,,"45:00",10.02,170,2712,10021.5'))
    expect(a).toMatchObject({ sport: 'run', min: 45, at: Date.UTC(2026, 10, 14, 7), src: 'import', title: 'Morning Run' })
    expect(a.km).toBeCloseTo(10.02, 2)
    expect(a.id).toMatch(/^i/)
  })

  it('keeps sport, leaves gym sessions, walks, short ones and our own uploads out', () => {
    const got = activitiesFromStravaExport(file(
      '1,"Nov 1, 2026, 7:00:00 AM",Ride,Ride,,1,1,1,3600,30000',
      '2,"Nov 2, 2026, 7:00:00 AM",Legs,Weight Training,,1,1,1,3600,0',
      '3,"Nov 3, 2026, 7:00:00 AM",Stroll,Walk,,1,1,1,3600,3000',
      '4,"Nov 4, 2026, 7:00:00 AM",Zwift,Virtual Ride,,1,1,1,3600,30000',
      '5,"Nov 5, 2026, 7:00:00 AM",Padel with Tom,Workout,,1,1,1,3600,0',
      '6,"Nov 6, 2026, 7:00:00 AM",Jog,Run,,1,1,1,120,400',
      '7,"Nov 7, 2026, 7:00:00 AM",Push,Run,Logged with openGym,1,1,1,3600,0',
      '8,"Nov 8, 2026, 7:00:00 AM",Crag day,Rock Climbing,,1,1,1,7200,0',
    ))
    expect(got.map(a => a.sport)).toEqual(['ride', 'racket', 'climb'])
  })

  it('comes in once, and not again when the health store already has the run', () => {
    const at = Date.UTC(2026, 10, 14, 7)
    const list = activitiesFromStravaExport(file('1,"Nov 14, 2026, 7:00:00 AM",Run,Run,,1,1,1,2700,10000'))
    const S = { workouts: [], activities: {} }
    expect(mergeImportedActivities(S, list)).toBe(1)
    expect(mergeImportedActivities(S, list)).toBe(0)
    // the same run read from Health Connect, two minutes off: not a second one
    expect(mergeHealthActivities(S, [{ id: 'hc1', sport: 'run', start: at + 120e3, end: at + 47 * 60e3 }], { src: 'hc', now: at + 864e5 })).toEqual([])
    // and the other way round
    const H = { workouts: [], activities: {} }
    mergeHealthActivities(H, [{ id: 'hc1', sport: 'run', start: at + 120e3, end: at + 47 * 60e3 }], { src: 'hc', now: at + 864e5 })
    expect(mergeImportedActivities(H, list)).toBe(0)
  })

  it('skips a session over a workout logged here', () => {
    const at = Date.UTC(2026, 10, 14, 7)
    const list = activitiesFromStravaExport(file('1,"Nov 14, 2026, 7:00:00 AM",Run,Run,,1,1,1,2700,10000'))
    expect(mergeImportedActivities({ workouts: [{ d: '2026-11-14', start: at - 60e3, end: at + 30 * 60e3 }], activities: {} }, list)).toBe(0)
  })

  it('parseImport tells the file by its header and brings activities only', () => {
    const csv = [HEAD, '1,"Nov 14, 2026, 7:00:00 AM",Run,Run,,1,1,1,2700,10000'].join('\n')
    const p = parseImport(csv, { unit: 'kg' })
    expect(p).toMatchObject({ kind: 'bodyweight', source: 'Strava', bodyweight: [] })
    expect(p.activities).toHaveLength(1)
    expect(parseImport([HEAD, '2,"Nov 2, 2026, 7:00:00 AM",Legs,Weight Training,,1,1,1,3600,0'].join('\n'), { unit: 'kg' }))
      .toEqual({ kind: 'bodyweight', source: 'Strava', bodyweight: [] })
  })
})

it('logs a brief offline manual activity without fabricating duration and safely retries the same capture', () => {
  const now = at('2026-11-02', 18)
  const activity = { d: '2026-11-02', sport: 'skateboard', min: null, effort: 'hard' }
  const S = {}
  const request = { id: 'request1', at: now, via: 'personal-hq', activity }
  expect(captureManualActivity(S, request)).toBe(true)
  expect(captureManualActivity(S, { ...request, at: now + 1000 })).toBe(false)
  expect(activitiesOf(S)).toEqual([
    expect.objectContaining({ ...activity, id: 'm-request1', src: 'manual', capturedVia: 'personal-hq', recordedAt: now }),
  ])
  expect(activityStimuli(S, now)).toEqual([])
  S.activities = withActivity(S.activities, 'm-request1', null, now + 500)
  expect(captureManualActivity(S, request)).toBe(false)
})

it('reconciles an offline manual ride with health imports and sync without counting its load twice', () => {
  const start = at('2026-11-02', 7)
  const now = start + 3600e3
  const capture = { d: '2026-11-02', sport: 'ride', min: 30, at: start, effort: 'hard' }
  const manual = { activities: withActivity({}, 'manual', capture, now), _ts: now }
  const health = { _ts: now + 1 }
  const record = { id: 'ride-1', sport: 'ride', origin: 'com.strava', start: start + 10e3,
    end: start + 1801e3, avgBpm: 138 }
  const opts = { src: 'hc', now: now + 1 }
  mergeHealthActivities(health, [record], opts)
  mergeHealthActivities(manual, [record], opts)
  const [beforeSync] = activitiesOf(manual)
  expect(beforeSync).toMatchObject({ id: 'manual', effort: 'hard', provenance: [
    { src: 'manual', at: start }, { src: 'hc', sourceId: 'ride-1', origin: 'com.strava', end: record.end, avgBpm: 138 },
  ] })
  const offline = { activities: withActivity({}, 'manual', capture, now), _ts: now }
  for (const synced of [mergeStates(offline, health), mergeStates(health, offline)]) {
    expect(activitiesOf(synced)).toEqual([beforeSync])
    expect(activityStimuli(synced, now)).toHaveLength(1)
    synced.activities = withActivity(synced.activities, 'manual', null, now + 2)
    mergeHealthActivities(synced, [record], { ...opts, now: now + 3 })
    expect(activitiesOf(synced)).toEqual([])
  }
})

it('retains active Health Connect walks and identifies explicitly named skateboarding', () => {
  const start = at('2026-11-02', 7)
  const now = start + 3600e3
  const record = { id: 'walk', sport: 'walk', start, end: start + 35 * 60e3, origin: 'com.synthetic' }
  const S = {}
  mergeHealthActivities(S, [
    { ...record, recordingMethod: 'active' },
    { ...record, id: 'automatic', recordingMethod: 'automatic' },
    { ...record, id: 'skate', sport: 'ski', title: 'Skateboarding' },
  ], { src: 'hc', now })
  expect(activitiesOf(S).map(a => a.sport).sort()).toEqual(['skateboard', 'walk'])
  expect(activitiesOf(S).find(a => a.sport === 'walk').recordingMethod).toBe('active')
})

it('keeps a correction or deletion when the same ride arrives from another device later', () => {
  const start = at('2026-11-02', 7)
  const now = start + 3600e3
  const activity = { d: '2026-11-02', sport: 'ride', at: start, min: 30 }
  const manual = { activities: withActivity({}, 'manual', activity, now), _ts: now }
  const health = { _ts: now + 1 }
  mergeHealthActivities(health, [{ id: 'ride-2', sport: 'ride', start, end: start + 30 * 60e3 }],
    { src: 'hc', now: now + 1 })
  const corrected = { ...manual, activities: withActivity(manual.activities, 'manual', { ...activity, at: start + 15 * 60e3 }, now + 2) }
  expect(activitiesOf(mergeStates(corrected, health))).toEqual([
    expect.objectContaining({ id: 'manual', at: start + 15 * 60e3 }),
  ])
  const deleted = { ...manual, activities: withActivity(corrected.activities, 'manual', null, now + 3) }
  expect(activitiesOf(mergeStates(health, deleted))).toEqual([])
  expect(streakInfo({ ...mergeStates(health, deleted), activityStreak: true }, activity.d).current).toBe(0)
})

it('keeps same-day activities distinct until a specific imported report is linked', () => {
  const d = '2026-11-02'
  const at = Date.parse(d + 'T14:00:00Z')
  const activities = {
    manualA: { d, sport: 'ride', min: 30, src: 'manual' },
    manualB: { d, sport: 'ride', min: 30, src: 'manual' },
    imported: { d, sport: 'ride', min: 30, src: 'hc', at, sourceId: 'record-a' },
  }
  expect(activitiesOf({ activities })).toHaveLength(3)
  const linked = linkActivityReports(activities, 'manualA', 'imported', at + 3600000)
  expect(linked).toBeTruthy()
  const reconciled = activitiesOf({ activities: linked })
  expect(reconciled).toHaveLength(2)
  expect(reconciled.find(a => a.id === 'manualA')).toMatchObject({ at, provenance: [{ id: 'manualA' }, { id: 'imported' }] })
  expect(reconciled.find(a => a.id === 'manualB').at).toBeUndefined()
})

it('retains invalidated activity history without crediting totals or recovery', () => {
  const d = '2026-11-02'
  const S = { activities: {
    a: { d, sport: 'ride', min: 30, src: 'manual', evidence: { classification: 'invalid', reason: 'Erroneous record', at: at(d) } },
    b: { d, sport: 'walk', min: 10, src: 'manual' },
  } }
  expect(activitiesOf(S)).toHaveLength(2)
  expect(activityTotals(S, d, d)).toMatchObject({ n: 1, min: 10 })
  expect(activityStimuli(S, at(d, 20))).toEqual(activityStimuli({ activities: { b: S.activities.b } }, at(d, 20)))
})

it('a matching valid report contributes only its own actuals when another source is invalid', () => {
  const d = '2026-11-02', start = at(d)
  const S = { activities: {
    manual: { d, sport: 'ride', min: 30, at: start, src: 'manual', km: 50, effort: 'hard', evidence: { classification: 'test' } },
    imported: { d, sport: 'ride', min: 30, at: start, src: 'hc', km: 10, effort: 'easy', duplicateOf: 'manual' },
  } }
  expect(activitiesOf(S)).toHaveLength(1)
  expect(activityTotals(S, d, d)).toMatchObject({ n: 1, min: 30, km: 10 })
  expect(activitiesOf(S, { qualified: true })[0]).toMatchObject({ id: 'imported', km: 10, effort: 'easy' })
})

it('holds a possible date-only duplicate from goal and recovery credit without merging reports', () => {
  const d = '2026-11-02', start = at(d, 9), now = at(d, 18)
  const S = { activities: {
    manual: { d, sport: 'ride', min: 35, src: 'manual', effort: 'hard' },
    imported: { d, sport: 'ride', min: 30, src: 'hc', at: start, sourceId: 'ride-one' },
  } }
  expect(activitiesOf(S)).toHaveLength(2)
  expect(activityTotals(S, d, d)).toMatchObject({ n: 1, min: 30 })
  expect(activityStimuli(S, now)).toHaveLength(1)
  const linked = linkActivityReports(S.activities, 'manual', 'imported', now)
  expect(linked).toBeTruthy()
  expect(activitiesOf({ activities: linked })).toHaveLength(1)
  expect(activityTotals({ activities: linked }, d, d)).toMatchObject({ n: 1, min: 35 })
})

it('preserves an explicit distinct-session decision through a later ordinary edit', () => {
  const d = '2026-11-02', start = at(d, 9), now = at(d, 18)
  const activities = { manual: { d, sport: 'ride', min: 35, src: 'manual', _ts: 10 },
    imported: { d, sport: 'ride', min: 30, src: 'hc', at: start, sourceId: 'ride-one', _ts: 10 } }
  const reviewed = { activities: linkActivityReports(activities, 'manual', 'imported', now, false), unit: 'kg' }
  const stale = { activities: { ...activities, manual: { ...activities.manual, note: 'later note', _ts: now + 1 } }, unit: 'kg' }
  const merged = mergeStates(reviewed, stale)
  expect(merged.activities.manual).toMatchObject({ distinctFrom: ['imported'], note: 'later note' })
  expect(activityTotals(merged, d, d)).toMatchObject({ n: 2, min: 65 })
})

it('preserves explicit skating and provider date information without inventing distance or effort', () => {
  const start = Date.parse('2026-11-02T23:00:00Z'), now = start + 3600000
  const S = { workouts: [{ id: 'test', start, end: now, evidence: { classification: 'test' } }] }
  mergeHealthActivities(S, [{ id: 'skating', sport: 'skate', start, end: start + 30 * 60000, startOffsetMinutes: 120, origin: 'com.synthetic' }], { src: 'hc', now })
  const [row] = activitiesOf(S)
  expect(row).toMatchObject({ sport: 'skate', d: '2026-11-03', min: 30, startOffsetMinutes: 120, sourceId: 'skating' })
  expect(row.km).toBeUndefined()
  expect(row.effort).toBeUndefined()
})

it('retains reviewed native activity corrections and source identity through a stale edit and late import', () => {
  const d = '2026-11-02', start = at(d, 9), now = at(d, 18)
  const original = { d, sport: 'ride', min: 30, src: 'manual', at: start, _ts: 1 }
  const corrected = correctActivity({ manual: original }, 'manual', { ...original, min: 20, at: start + 15 * 60000 }, { actor: 'owner', now })
  const merged = mergeStates({ activities: corrected, unit: 'kg' }, { activities: { manual: { ...original, _ts: now + 1, note: 'later note' } }, unit: 'kg' })
  expect(merged.activities.manual).toMatchObject({ min: 20, at: start + 15 * 60000, note: 'later note', originalTime: { at: start }, corrections: [{ actor: 'owner' }] })
  mergeHealthActivities(merged, [{ id: 'ride', sport: 'ride', start, end: start + 30 * 60000 }], { src: 'hc', now: now + 2 })
  expect(activitiesOf(merged)).toEqual([expect.objectContaining({ min: 20, provenance: expect.arrayContaining([expect.objectContaining({ sourceId: 'ride' })]) })])
})

it('holds credit if concurrently confirmed same and distinct decisions disagree', () => {
  const d = '2026-11-02', start = at(d, 9)
  const S = { activities: { manual: { d, sport: 'ride', min: 35, src: 'manual', distinctFrom: ['imported'] },
    imported: { d, sport: 'ride', min: 30, at: start, src: 'hc', duplicateOf: 'manual' } } }
  expect(activitiesOf(S)).toHaveLength(2)
  expect(activitiesOf(S).find(row => row.id === 'manual').matchConflict).toBe(true)
  expect(activityTotals(S, d, d)).toMatchObject({ n: 0, min: 0 })
})

it('resolves conflicting links through explicit review and stale replay', () => {
  const d = '2026-11-02', start = at(d, 9), now = at(d, 18)
  const activities = { manual: { d, sport: 'ride', min: 35, src: 'manual', distinctFrom: ['imported'], _ts: 1 },
    imported: { d, sport: 'ride', min: 30, at: start, src: 'hc', duplicateOf: 'manual', _ts: 1 } }
  for (const same of [true, false]) {
    const reviewed = linkActivityReports(activities, 'manual', 'imported', now, same)
    expect(reviewed).toBeTruthy()
    const merged = mergeStates({ activities: reviewed, unit: 'kg' }, { activities: { ...activities,
      manual: { ...activities.manual, _ts: now + 1 } }, unit: 'kg' })
    expect(activityTotals(merged, d, d)).toMatchObject({ n: same ? 1 : 2, min: same ? 35 : 65 })
  }
})

it('provider identity survives contradictory distinct markers', () => {
  const d = '2026-11-02', start = at(d, 9)
  const S = { activities: { a: { d, sport: 'ride', min: 30, at: start, src: 'hc', sourceId: 'ride', distinctFrom: ['b'] },
    b: { d, sport: 'ride', min: 30, at: start, src: 'hc', sourceId: 'ride' } } }
  expect(activitiesOf(S)).toHaveLength(1)
  expect(activityTotals(S, d, d)).toMatchObject({ n: 1, min: 30 })
})

it('retains brief deliberately recorded walks and cycling while ignoring automatic short sessions', () => {
  const start = at('2026-11-02', 9), now = start + 3600000
  const S = {}
  mergeHealthActivities(S, [
    { id: 'walk', sport: 'walk', start, end: start + 3 * 60000, recordingMethod: 'active' },
    { id: 'ride', sport: 'ride', start, end: start + 2 * 60000, recordingMethod: 'manual' },
    { id: 'automatic', sport: 'hike', start, end: start + 3 * 60000, recordingMethod: 'automatic' },
  ], { src: 'hc', now })
  expect(activitiesOf(S).map(row => [row.sport, row.min]).sort()).toEqual([['ride', 2], ['walk', 3]])
})
