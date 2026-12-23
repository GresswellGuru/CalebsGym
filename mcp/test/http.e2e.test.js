// MCP over HTTP (http.js) against the real api/server.js in a child process: an official MCP
// client signs in with scoped tokens made through the api's own routes, and what it may list, read
// and write is exactly what each token holds, for its own profile only, until it is revoked.
// Needs api/'s dependencies, like log-workout.e2e.test.js.
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { todaySnapshot } from '../../frontend/src/lib/fitness-coach/today.js'
import { mergeStates } from '../../frontend/src/lib/sync-merge.ts'
import { calendarFixture } from '../../frontend/src/lib/fitness-coach/calendar-rehab.fixture.js'
import { recordCoachEvent } from '../../frontend/src/lib/fitness-coach/profile.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'api')
const HAVE_API = fs.existsSync(path.join(API, 'node_modules', '@simplewebauthn', 'server'))
if (!HAVE_API && process.env.CI) throw new Error('api/node_modules is missing: run `npm ci` in api/ before the MCP tests in CI')

const SECRET = crypto.randomBytes(32).toString('hex')
const A = 'u_http_a', B = 'u_http_b', HQ = 'u_http_hq', DOT = 'u_http_dot', REHAB = 'u_http_rehab', ACTIVITY = 'u_http_activity', CALENDAR = 'u_http_calendar', QUALITY = 'u_http_quality', TRANSITION = 'u_http_transition', APPROVAL = 'u_http_approval', FORTNIGHT = 'u_http_fortnight', RECOVERY = 'u_http_recovery'
const cookie = (uid, sv = 0) => {
  const payload = `${uid}:${Date.now() + 86400000}:${sv}:c`
  return 'gymsid=' + payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url')
}
const session = uid => { const c = cookie(uid); return c.slice('gymsid='.length) }
const DOC = name => ({
  unit: 'kg', restSec: 120,
  routines: [{ id: 'r1', name: name + ' push', ex: [{ id: '0025', sets: 3, reps: 5, weight: 100, mode: 'reps', restSec: 180 }], _ts: 1000 }],
  week: { 1: ['r1'] },
  workouts: [{ id: 'w-old', d: '2026-10-13', start: 1760371200000, end: 1760374800000, routineIds: ['r1'], routineId: 'r1', name: name + ' day', prs: [], entries: [{ id: '0025', sets: [{ w: 100, r: 5, done: true }], topW: 100, target: null }] }],
  exWeights: {}, customEx: [], bodyweight: [{ d: '2026-10-13', w: 80, t: 1000 }],
  coach: { chat: [{ text: 'private' }] }, _rev: 5, _wid: 'w-seed', _ts: 1000,
})

let child, dataDir, apiBase, mcp, mcpUrl, log = ''
const stored = uid => JSON.parse(fs.readFileSync(path.join(dataDir, `state-${uid}.json`), 'utf8'))
async function makeToken(uid, scopes) {
  const r = await fetch(apiBase + '/api/tokens', { method: 'POST', headers: { Cookie: cookie(uid), 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'test', scopes }) })
  return r.json()
}
async function connect(token) {
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl), { requestInit: { headers: { Authorization: 'Bearer ' + token } } }))
  return client
}
const call = async (client, name, args = {}) => {
  const r = await client.callTool({ name, arguments: args })
  const text = r.content[0].text
  return r.isError ? { error: text } : JSON.parse(text)
}
const post = (headers, body = { jsonrpc: '2.0', id: 1, method: 'tools/list' }) =>
  fetch(mcpUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) })

describe.skipIf(!HAVE_API)('MCP over HTTP with scoped tokens', () => {
  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-mcp-http-'))
    fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 })
    fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({ users: [A, B, HQ, DOT, REHAB, ACTIVITY, CALENDAR, QUALITY, TRANSITION, APPROVAL, FORTNIGHT, RECOVERY].map(id => ({ id, name: id, created: new Date().toISOString() })), creds: [], subs: [], invites: [] }))
    fs.writeFileSync(path.join(dataDir, `state-${A}.json`), JSON.stringify(DOC('Ana')))
    fs.writeFileSync(path.join(dataDir, `state-${B}.json`), JSON.stringify(DOC('Bo')))
    fs.writeFileSync(path.join(dataDir, `state-${HQ}.json`), JSON.stringify(DOC('Synthetic HQ')))
    fs.writeFileSync(path.join(dataDir, `state-${DOT}.json`), JSON.stringify(DOC('Synthetic Dot')))
    const recovery = DOC('Synthetic recovery')
    recordCoachEvent(recovery, { kind: 'goals', id: 'recovery-goals', at: 1000, value: [] })
    recordCoachEvent(recovery, { kind: 'checkIn', id: 'old-observation', at: 1000, value: { pain: 2, swelling: 'same' } })
    fs.writeFileSync(path.join(dataDir, `state-${RECOVERY}.json`), JSON.stringify(recovery))

    const quality = { ...DOC('Synthetic opportunity'), workouts: [] }
    const now = Date.now()
    recordCoachEvent(quality, { kind: 'prescription', id: 'quality-rules', at: now - 1000, value: {
      validUntil: now + 86400000, maxCheckInAgeMs: 86400000,
      exercises: { '0025': { maxKg: 200, maxReps: 20, maxRows: 8, allowProgression: false } },
    } })
    recordCoachEvent(quality, { kind: 'personalGoals', id: 'quality-goal', at: now - 1000,
      value: [{ label: 'Comfortable movement', metric: 'qualitative', priority: 2, exerciseIds: ['0025'] }] })
    fs.writeFileSync(path.join(dataDir, `state-${QUALITY}.json`), JSON.stringify(quality))
    const rehab = { ...DOC('Synthetic rehab'), workouts: [], routines: ['daily', 'alternate'].map(id => ({
      id, name: id, prog: 'off', ex: [{ id: '0025', sets: 1, reps: 5, weight: 0 }]
    })) }
    fs.writeFileSync(path.join(dataDir, `state-${REHAB}.json`), JSON.stringify(rehab))
    const activityDay = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
    const external = { ...DOC('Synthetic activity'), workouts: [], activities: {
      manual: { d: activityDay, sport: 'ride', min: 35, src: 'manual', _ts: 1 },
      imported: { d: activityDay, sport: 'ride', min: 30, src: 'hc', sourceId: 'synthetic-ride', origin: 'com.synthetic', at: Date.parse(activityDay + 'T12:00:00Z'), _ts: 1 },
    } }
    recordCoachEvent(external, { kind: 'goals', id: 'activity-goal', at: Date.now() - 1000, value: [{
      exerciseIds: [], muscles: [], stimulus: 'conditioning', metric: 'sessions', windowDays: 7, minimum: 1, ideal: 3, priority: 1,
      activity: { sports: ['ride'], minMinutes: 10 },
    }] })
    fs.writeFileSync(path.join(dataDir, `state-${ACTIVITY}.json`), JSON.stringify(external))
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
    const at = Date.parse(yesterday + 'T08:00:00Z')
    const calendar = { ...DOC('Synthetic Calendar'), ...calendarFixture(at) }
    calendar.workouts = [{ id: 'old-calendar-actual', d: yesterday, start: at + 1000, end: at + 2000, entries: [{ id: '0025', target: { mode: 'reps' }, sets: [{ done: true, r: 5, w: 10 }, { done: true, r: 5, w: 10 }] }] }]
    calendar.activities = { 'm-cycle': { d: yesterday, at: at + 60000, sport: 'ride', min: 10, src: 'manual' } }
    recordCoachEvent(calendar, { id: 'fresh-check', kind: 'checkIn', at: Date.now() - 100, value: { pain: 0, swelling: 'same' } })
    fs.writeFileSync(path.join(dataDir, `state-${CALENDAR}.json`), JSON.stringify(calendar))
    const transition = structuredClone(calendar)
    const prescription = transition.fitnessCoachEvents.find(event => event.id === 'program')
    prescription.at = Date.parse(yesterday + 'T00:00:00Z')
    const activeStage = prescription.value.programme.stages[0]
    activeStage.blocks = activeStage.blocks.filter(block => !block.sport)
    prescription.value.programme.stages.push({ ...structuredClone(activeStage), id: 'two' })
    prescription.value.programme.transitionRule = { id: 'rule', fromStage: 'one', toStage: 'two', authorised: true, source: 'Synthetic', periodDays: 1, minimumRecoveryObservations: 1, requiredToleranceSports: [] }
    transition.workouts[0].entries[0].target.calendarOccurrence = { id: `program:activation:daily:${yesterday}`, revisionId: 'program', activationId: 'activation', blockId: 'daily', day: yesterday }
    transition.activities = {}
    fs.writeFileSync(path.join(dataDir, `state-${TRANSITION}.json`), JSON.stringify(transition))
    const fortnightStart = new Date(now - 14 * 86400000).toISOString().slice(0, 10)
    const fortnight = { ...DOC('Synthetic fortnight'), ...calendarFixture(Date.parse(fortnightStart + 'T00:00:00Z')) }
    const rule = fortnight.fitnessCoachEvents.find(event => event.id === 'program')
    rule.value.validUntil = rule.value.priorValidUntil = now + 7 * 86400000
    const stage = rule.value.programme.stages[0]
    stage.blocks = stage.blocks.filter(block => !block.sport)
    rule.value.programme.stages.push({ ...structuredClone(stage), id: 'two' })
    rule.value.programme.transitionRule = { id: 'rule-fortnight', fromStage: 'one', toStage: 'two', authorised: true, source: 'Synthetic', periodDays: 14, minimumRecoveryObservations: 14, requiredToleranceSports: [] }
    for (let i = 0; i < 13; i++) {
      const at = Date.parse(fortnightStart + 'T08:00:00Z') + i * 86400000
      const day = new Date(at).toISOString().slice(0, 10)
      fortnight.workouts.push({ id: `day-${i}`, d: day, start: at, end: at + 1000, entries: [{ id: '0025', target: { mode: 'reps', calendarOccurrence: { id: `program:activation:daily:${day}`, revisionId: 'program', activationId: 'activation', blockId: 'daily', day } }, sets: [{ done: true, r: 5, w: 10 }, { done: true, r: 5, w: 10 }] }] })
      recordCoachEvent(fortnight, { id: `check-${i}`, kind: 'checkIn', at, value: { pain: 0, swelling: 'same' } })
    }
    recordCoachEvent(fortnight, { id: 'fortnight-goal', kind: 'goals', at: now - 1000, value: [{ exerciseIds: ['0025'], muscles: [], metric: 'sessions', windowDays: 7, minimum: 1, ideal: 3, priority: 1 }] })
    recordCoachEvent(fortnight, { id: 'fortnight-quality', kind: 'personalGoals', at: now - 1000, value: [{ label: 'Comfortable movement', metric: 'qualitative', exerciseIds: ['0025'], priority: 2 }] })
    fs.writeFileSync(path.join(dataDir, `state-${FORTNIGHT}.json`), JSON.stringify(fortnight))
    const approval = structuredClone(transition)
    approval.fitnessCoachEvents.find(event => event.id === 'program').value.programme.transitionRule.authorised = false
    fs.writeFileSync(path.join(dataDir, `state-${APPROVAL}.json`), JSON.stringify(approval))
    child = spawn(process.execPath, ['server.js'], {
      cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'http://localhost:8080', RP_ID: 'localhost', MCP: 'on' },
    })
    child.stderr.on('data', d => { log += d })
    const port = await new Promise((resolve, reject) => {
      const give = setTimeout(() => reject(new Error('server never announced a port:\n' + log)), 20000)
      child.stdout.on('data', d => { log += d; const m = /gym-api on :(\d+)/.exec(log); if (m) { clearTimeout(give); resolve(+m[1]) } })
      child.once('exit', code => { clearTimeout(give); reject(new Error(`server exited (${code}):\n${log}`)) })
    })
    apiBase = `http://127.0.0.1:${port}`
    delete process.env.OPENGYM_DATA
    const { createMcpHandler } = await import('../src/http.js')
    const handle = createMcpHandler({ apiUrl: apiBase, allowedOrigins: ['https://gym.example.com'] })
    mcp = http.createServer((req, res) => handle(req, res))
    await new Promise(r => mcp.listen(0, '127.0.0.1', r))
    mcpUrl = `http://127.0.0.1:${mcp.address().port}/mcp`
  }, 30000)
  afterAll(() => { child?.kill('SIGKILL'); mcp?.close(); fs.rmSync(dataDir, { recursive: true, force: true }) })

  test('reconciles a native recovery observation without a prescription and reports the same clinical hold', async () => {
    const reader = await connect((await makeToken(RECOVERY, { fitness: 'view' })).token)
    const headers = { Cookie: cookie(RECOVERY), 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }
    const get = async () => (await (await fetch(apiBase + '/api/data', { headers })).json()).state
    const put = state => fetch(apiBase + '/api/data', { method: 'PUT', headers,
      body: JSON.stringify({ state, baseRev: state._rev, baseWid: state._wid, trainerSync: true, stamped: true }) })
    try {
      const local = await get()
      const remote = await get()
      const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
      const at = Date.parse(day + 'T00:01:00+11:00')
      recordCoachEvent(local, { kind: 'checkIn', id: 'offline-observation', at, value: { pain: 3, swelling: 'less' } })
      recordCoachEvent(remote, { kind: 'personalGoals', id: 'concurrent-goal', at, value: [] })
      expect((await put(remote)).status).toBe(200)
      expect((await put(local)).status).toBe(409)
      const latest = await get()
      const merged = mergeStates(latest, local)
      merged._rev = latest._rev; merged._wid = latest._wid
      expect((await put(merged)).status).toBe(200)
      const synced = await get()
      const after = await call(reader, 'fitness_summary', { day, minutes: 60 })
      expect(after.today.recovery).toEqual({ status: 'unassessed', at, observation: { pain: 3, swelling: 'less' } })
      expect(after.today.workout).toMatchObject({ reason: 'approval-unavailable', entries: [] })
      expect(after.today).toEqual(JSON.parse(JSON.stringify(todaySnapshot(synced, { now: after.serverTime, day, minutes: 60 }))))
      expect(after.freshness.deviceEvidence).toBe('unknown')
      expect(synced.fitnessCoachEvents.some(event => event.id === 'concurrent-goal')).toBe(true)
    } finally { await reader.close() }
  })

  test('recommends a persisted qualitative opportunity through the scoped reader', async () => {
    const reader = await connect((await makeToken(QUALITY, { fitness: 'view' })).token)
    try {
      const result = await call(reader, 'recommend_workout', { day: new Date().toISOString().slice(0, 10), minutes: 15 })
      expect(result.workout.entries.map(entry => entry.id)).toEqual(['0025'])
      expect(result.goals[0]).toMatchObject({ metric: 'qualitative', label: 'Comfortable movement' })
      expect(result.goals[0]).not.toHaveProperty('coverage')
      const summary = await call(reader, 'fitness_summary', { day: new Date().toISOString().slice(0, 10), minutes: 15 })
      expect(summary.today.workout.entries.map(entry => entry.id)).toEqual(result.workout.entries.map(entry => entry.id))
      expect(summary.today.goals).toEqual(result.goals)
      expect(summary.freshness).toMatchObject({ source: 'server-snapshot', deviceEvidence: 'unknown' })
    } finally { await reader.close() }
  })

  test('reads confirmed open-ended validity through authenticated sync and preserves it across legacy omission', async () => {
    const headers = { Cookie: cookie(QUALITY), 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }
    const get = async () => (await (await fetch(apiBase + '/api/data', { headers })).json()).state
    const put = state => fetch(apiBase + '/api/data', { method: 'PUT', headers, body: JSON.stringify({ state, baseRev: state._rev, baseWid: state._wid }) })
    const state = await get()
    const prior = state.fitnessCoachEvents.find(event => event.kind === 'prescription').value
    recordCoachEvent(state, { kind: 'prescription', id: 'quality-open-ended', at: Date.now(), value: { ...prior, validUntil: null, openEnded: true } })
    expect((await put(state)).status).toBe(200)
    const reader = await connect((await makeToken(QUALITY, { fitness: 'view' })).token)
    try {
      const summary = await call(reader, 'fitness_summary')
      expect(summary.restrictions).toMatchObject({ validUntil: null, openEnded: true, eligibleExerciseIds: ['0025'] })
      expect(summary.today.workout.entries.map(entry => entry.id)).toEqual(['0025'])
      const legacy = await get()
      delete legacy.fitnessCoachEvents
      expect((await put(legacy)).status).toBe(200)
      expect((await call(reader, 'fitness_summary')).restrictions).toEqual(summary.restrictions)
      const renewed = await get()
      recordCoachEvent(renewed, { kind: 'prescription', id: 'quality-expired', at: Date.now(), value: { ...prior, validUntil: Date.now() - 1 } })
      expect((await put(renewed)).status).toBe(200)
      const expired = await call(reader, 'fitness_summary')
      expect(expired.restrictions).toMatchObject({ openEnded: false, eligibleExerciseIds: [] })
      expect(expired.today.workout.entries).toEqual([])
    } finally { await reader.close() }
  })

  test('explicit personal edits use narrow grants, revisions and replay receipts', async () => {
    const scopes = { fitness: 'view', fitnessEdits: 'apply' }
    const editor = await connect((await makeToken(DOT, scopes)).token)
    const reader = await connect((await makeToken(DOT, { fitness: 'view' })).token)
    try {
      const names = (await editor.listTools()).tools.map(t => t.name)
      expect(names).toContain('save_personal_goal')
      expect(names).toContain('save_custom_exercise')
      expect(names).toContain('save_personal_routine')
      expect(names).not.toContain('delete_routine')
      const summary = await call(reader, 'fitness_summary')
      const base = { revision: summary.revision, wid: summary.wid }
      const input = { ...base, requestId: 'dot-goal', goal: { label: 'Synthetic comfortable week', metric: 'qualitative', priority: 2, activity: { sports: ['walk'] }, assessments: [{ text: 'Reported a comfortable walk; dates uncertain', certainty: 'uncertain' }] } }
      const receipt = await call(editor, 'save_personal_goal', input)
      expect(receipt).toMatchObject({ action: 'save-goal', replayed: false, verified: true })
      expect(await call(editor, 'save_personal_goal', input)).toMatchObject({ replayed: true })
      const quality = (await call(reader, 'fitness_summary')).goals.find(goal => goal.label === 'Synthetic comfortable week')
      expect(quality).toMatchObject({ metric: 'qualitative', priority: 2, assessments: input.goal.assessments, participation: [] })
      expect(quality).not.toHaveProperty('coverage')
      expect(await call(editor, 'save_personal_goal', { revision: receipt.revision, wid: receipt.wid, requestId: 'invented-target', index: 0, goal: { ideal: 2 } })).toHaveProperty('error')
      expect(await call(editor, 'save_personal_goal', { ...input, requestId: 'dot-stale' })).toHaveProperty('error')
      expect(await call(reader, 'save_personal_goal', input)).toHaveProperty('error')
      const next = { revision: receipt.revision, wid: receipt.wid }
      const edit = await call(editor, 'save_personal_goal', { ...next, requestId: 'dot-edit', index: 0, goal: { label: 'Synthetic revised week' } })
      expect(edit).toMatchObject({ verified: true, record: { label: 'Synthetic revised week', metric: 'qualitative' } })
      const ex = await call(editor, 'save_custom_exercise', { revision: edit.revision, wid: edit.wid, requestId: 'dot-exercise', exercise: { name: 'Synthetic orbital grip drill', body_part: 'lower arms' } })
      expect(ex).toMatchObject({ verified: true })
      const routine = await call(editor, 'save_personal_routine', { revision: ex.revision, wid: ex.wid, requestId: 'dot-routine', routine: { name: 'Synthetic routine', exercises: [{ exercise: ex.record.id, sets: 2, reps: 5 }] } })
      expect(routine).toMatchObject({ verified: true })
      const changed = await call(editor, 'save_personal_routine', { revision: routine.revision, wid: routine.wid, requestId: 'dot-routine-edit', routineId: routine.record.id, routine: { name: 'Synthetic routine revised' } })
      expect(changed).toMatchObject({ verified: true, record: { name: 'Synthetic routine revised' } })
      expect(await call(editor, 'save_custom_exercise', { revision: changed.revision, wid: changed.wid, requestId: 'dot-exercise-duplicate', exercise: { name: 'Synthetic orbital grip drill', body_part: 'lower arms' } })).toHaveProperty('error')

    } finally { await editor.close(); await reader.close() }
  })

  test('ordinary programme schedules expose stable routine IDs even for duplicate names', async () => {
    const headers = { Cookie: cookie(DOT), 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }
    const { state } = await (await fetch(apiBase + '/api/data', { headers })).json()
    state.routines.push({ ...state.routines[0], id: 'same-name' })
    state.programmes = { ordinary: { id: 'ordinary', name: 'Synthetic block', days: { 1: ['same-name'], 2: ['r1'] }, weeks: [{ rpe: 7 }] } }
    expect((await fetch(apiBase + '/api/data', { method: 'PUT', headers, body: JSON.stringify({ state, baseRev: state._rev, baseWid: state._wid }) })).status).toBe(200)
    const reader = await connect((await makeToken(DOT, { routines: 'view', plans: 'view', fitness: 'view' })).token)
    try {
      const routines = await call(reader, 'list_routines')
      expect(routines.routines.filter(r => r.name === state.routines[0].name).map(r => r.id)).toEqual(['r1', 'same-name'])
      expect((await call(reader, 'get_programme')).programmes[0].schedule).toMatchObject({ kind: 'weekdays', day_routine_ids: { Monday: ['same-name'], Tuesday: ['r1'] } })
      expect((await reader.listTools()).tools.map(t => t.name)).not.toContain('save_personal_routine')
      expect((await reader.listTools()).tools.map(t => t.name)).not.toContain('apply_stage_transition')
    } finally { await reader.close() }
  })

  test('Personal HQ reads, logs, adapts and applies only the exact owner-approved goal revision', async () => {
    const now = Date.now()
    const day = new Date(now).toISOString().slice(0, 10)
    const bounds = { maxKg: 200, maxReps: 20, maxRows: 8, allowProgression: true }
    const state = { ...DOC('Synthetic HQ'), workouts: [], _rev: 6, _wid: 'hq-seed' }
    const goal = { label: 'Synthetic conditioning', exerciseIds: ['0025'], muscles: ['chest'],
      stimulus: 'conditioning', activity: { sports: ['ride'], minMinutes: 20 }, windowDays: 7, priority: 2, minimum: 1, ideal: 1 }
    const rehabGoal = { ...goal, label: 'Synthetic protected goal', exerciseIds: ['0289'], priority: 1, stimulus: 'strength', activity: null }
    recordCoachEvent(state, { kind: 'goals', value: [goal, rehabGoal], id: 'seed-goals', at: now - 1000 })
    recordCoachEvent(state, { kind: 'prescription', id: 'seed-rules', at: now - 1000, value: {
      validUntil: now + 86400000, maxCheckInAgeMs: 86400000,
      exercises: {
        '0025': { ...bounds, stimulus: 'conditioning', response: { swelling: 'more', action: 'exclude' } },
        '0289': { ...bounds, minWorkRows: 2, stimulus: 'strength', rehab: { startsAt: now + 3600000, intervalHours: 24, windowHours: 4 } },
      },
    } })
    recordCoachEvent(state, { kind: 'checkIn', id: 'seed-checkin', at: now - 1000, value: { pain: 0, swelling: 'same' } })
    const sessionHeaders = uid => ({ Cookie: cookie(uid), 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' })
    const original = (await (await fetch(apiBase + '/api/data', { headers: sessionHeaders(HQ) })).json()).state
    const saved = await fetch(apiBase + '/api/data', { method: 'PUT', headers: sessionHeaders(HQ),
      body: JSON.stringify({ state, baseRev: original._rev, baseWid: original._wid }) })
    expect(saved.status).toBe(200)
    const reader = await connect((await makeToken(HQ, { fitness: 'view' })).token)
    const logger = await connect((await makeToken(HQ, { fitness: 'apply' })).token)
    const programmer = await connect((await makeToken(HQ, { fitness: 'view', fitnessProgram: 'apply' })).token)
    const corrector = await connect((await makeToken(HQ, { fitness: 'apply', fitnessHistory: 'apply' })).token)
    const exerciseLogger = await connect((await makeToken(HQ, { workouts: 'apply' })).token)
    const foreign = await connect((await makeToken(A, { fitness: 'view' })).token)
    const review = (uid, body, headers = sessionHeaders(uid)) => fetch(apiBase + '/api/personal-hq/review', {
      method: 'POST', headers, body: JSON.stringify(body),
    })
    try {
      expect((await reader.listTools()).tools.map(t => t.name).sort()).toEqual(['fitness_history', 'fitness_summary', 'recommend_workout', 'review_rehab_stage'])
      expect((await logger.listTools()).tools.map(t => t.name)).not.toContain('propose_goal_change')
      expect((await call(foreign, 'fitness_summary')).goals).toEqual([])
      const summary = await call(reader, 'fitness_summary')
      expect(summary.goals[0]).toMatchObject({ coverage: 0, ideal: 1 })
      expect(summary.recovery.status).toBe('fresh')
      const plan = { day, minutes: 15 }
      expect(await call(reader, 'recommend_workout', plan)).toMatchObject({
        unit: 'kg', workout: { entries: [{ id: '0025', name: 'barbell bench press' }] },
      })
      expect((await call(reader, 'recommend_workout', { ...plan, unavailable: ['barbell'] })).workout.entries).toEqual([])
      const base = { revision: summary.revision, wid: summary.wid }
      const log = { ...base, requestId: 'synthetic-ride', activity: { d: day, sport: 'ride', at: now - 30 * 60000, min: 25, effort: 'hard' } }
      const receipt = await call(logger, 'log_activity', log)
      expect(receipt).toMatchObject({ action: 'activity', replayed: false })
      expect(await call(logger, 'log_activity', log)).toMatchObject({ id: receipt.id, replayed: true })
      const stale = await logger.callTool({ name: 'log_activity', arguments: { ...log, requestId: 'another-id' } })
      expect(stale.isError).toBe(true)
      expect(stale.structuredContent.code).toBe('stale-revision')
      const adapted = await call(reader, 'recommend_workout', plan)
      expect(adapted.workout.entries).toEqual([])
      expect(adapted.workout.recentActivity).toBe('hold-progression')
      const fresh = await call(reader, 'fitness_summary')
      expect(fresh.goals[0]).toMatchObject({ coverage: 1 })
      const atFresh = { revision: fresh.revision, wid: fresh.wid }
      const direct = await connect((await makeToken(HQ, { fitness: 'view', fitnessEdits: 'apply' })).token)
      try {
        const denied = await direct.callTool({ name: 'save_personal_goal', arguments: { ...atFresh, requestId: 'protected-goal', index: 1, goal: { ideal: 2 } } })
        expect(denied.structuredContent.code).toBe('restriction-conflict')
        const deniedRoutine = await direct.callTool({ name: 'save_personal_routine', arguments: { ...atFresh, requestId: 'protected-routine', routine: { name: 'Synthetic prescribed dose', exercises: [{ exercise: '0289', sets: 20, reps: 100 }] } } })
        expect(deniedRoutine.structuredContent.code).toBe('restriction-conflict')
      } finally { await direct.close() }
      const blocked = await programmer.callTool({ name: 'propose_goal_change', arguments: { ...atFresh, change: { index: 1, ideal: 2 } } })
      expect(blocked.structuredContent.code).toBe('restriction-conflict')
      const change = await call(programmer, 'propose_goal_change', { ...atFresh, change: { index: 0, ideal: 2 } })
      const forged = await programmer.callTool({ name: 'apply_goal_change', arguments: { revision: fresh.revision, approval: change.proposal } })
      expect(forged.isError).toBe(true)
      expect(forged.structuredContent.code).toBe('approval-required')
      expect((await review(A, { proposal: change.proposal, action: 'preview' })).status).toBe(403)
      const shown = await (await review(HQ, { proposal: change.proposal, action: 'preview' })).json()
      expect(shown.after.ideal).toBe(2)
      const connector = (await makeToken(HQ, { fitness: 'view', fitnessProgram: 'apply' })).token
      expect((await review(HQ, { proposal: change.proposal, action: 'approve', reviewId: shown.reviewId }, {
        Authorization: 'Bearer ' + connector, 'Content-Type': 'application/json',
      })).status).toBe(401)
      expect((await review(HQ, { proposal: change.proposal, action: 'approve', reviewId: 'wrong' })).status).toBe(400)
      const approval = await (await review(HQ, { proposal: change.proposal, action: 'approve', reviewId: shown.reviewId })).json()
      const recovery = await call(logger, 'log_recovery', { ...atFresh, requestId: 'checkin-1',
        observation: { at: now, pain: 3, swelling: 'more' } })
      expect(recovery.action).toBe('recovery')
      const staleApply = await programmer.callTool({ name: 'apply_goal_change', arguments: { revision: fresh.revision, approval: approval.approval } })
      expect(staleApply.structuredContent.code).toBe('stale-revision')
      const current = await call(reader, 'fitness_summary')
      expect(current.goals[0].ideal).toBe(1)
      expect(current.recovery.observation.swelling).toBe('more')
      const next = await call(programmer, 'propose_goal_change', {
        revision: current.revision, wid: current.wid, change: { index: 0, ideal: 2 },
      })
      const shownNext = await (await review(HQ, { proposal: next.proposal, action: 'preview' })).json()
      const approved = await (await review(HQ, { proposal: next.proposal, action: 'approve', reviewId: shownNext.reviewId })).json()
      const args = { revision: current.revision, approval: approved.approval }
      expect(await call(programmer, 'apply_goal_change', args)).toMatchObject({ action: 'apply', replayed: false })
      expect(await call(programmer, 'apply_goal_change', args)).toMatchObject({ action: 'apply', replayed: true })
      const final = await call(reader, 'fitness_summary')
      expect(final.goals[0].ideal).toBe(2)
      expect(final.restrictions.exercises['0025'].response.swelling).toBe('more')
      expect((await call(reader, 'recommend_workout', plan)).workout.entries).toEqual([])
      const completed = { date: new Date(now - 86400000).toISOString().slice(0, 10),
        name: 'Synthetic completed session', exercises: [{ exercise: '0025', sets: [{ reps: 5, weight: 20 }] }] }
      expect(await call(exerciseLogger, 'log_workout', completed)).toMatchObject({ logged: true })
      expect(await call(exerciseLogger, 'log_workout', completed)).toMatchObject({ duplicate: true })
      expect((await call(reader, 'fitness_summary')).recentTraining.completedWorkouts).toBe(1)
      const date = new Date(now - 2 * 86400000).toISOString().slice(0, 10)
      const range = { from: date, to: day }
      const history = await call(reader, 'fitness_history', range)
      const batch = { revision: history.revision, wid: history.wid, requestId: 'history-sdk',
        operations: [
          { kind: 'workout', d: date, entries: [{ id: '0025', sets: [{ r: 3, jumpHeightCm: 20, rangeOfMotionDeg: 85 }] }] },
          { kind: 'activity-range', ...range, sport: 'other', count: 2 },
        ] }
      expect(await call(logger, 'log_fitness_history', batch)).toMatchObject({ replayed: false })
      expect(await call(logger, 'log_fitness_history', batch)).toMatchObject({ replayed: true })
      const updated = await call(reader, 'fitness_history', range)
      expect(updated.activityRanges).toMatchObject([{ count: 2 }])
      const reported = updated.workouts.find(workout => workout.reported)
      expect(reported.start).toBeUndefined()
      expect(reported.entries[0].sets[0]).toMatchObject({ jumpHeightCm: 20, rangeOfMotionDeg: 85 })
      const beforeCorrection = await call(reader, 'fitness_summary')
      const ride = updated.activities.find(activity => activity.sport === 'ride')
      const correction = { revision: updated.revision, wid: updated.wid, requestId: 'history-ride-correction',
        operations: [{ kind: 'correct-activity', id: ride.id, changes: { min: 15, effort: 'easy' } }] }
      expect(await call(corrector, 'log_fitness_history', correction)).toMatchObject({ replayed: false })
      const afterCorrection = await call(reader, 'fitness_summary')
      expect(afterCorrection.goals[0].coverage).toBe(beforeCorrection.goals[0].coverage - 1)
      expect(afterCorrection.recovery.holdProgressionForActivity).toBe(false)
      const beforeInvalidation = await call(reader, 'fitness_history', range)
      const classify = { revision: beforeInvalidation.revision, wid: beforeInvalidation.wid, requestId: 'exclude-sdk',
        operations: [{ kind: 'classify-evidence', record: 'workout', id: reported.id, classification: 'test', reason: 'Synthetic trial' }] }
      expect(await call(logger, 'log_fitness_history', classify)).toHaveProperty('error')
      expect(await call(corrector, 'log_fitness_history', classify)).toMatchObject({ replayed: false })
      expect(await call(corrector, 'log_fitness_history', classify)).toMatchObject({ replayed: true })
      const invalidated = await call(reader, 'fitness_history', range)
      expect(invalidated.workouts.find(w => w.id === reported.id)).toMatchObject({ evidence: { classification: 'test' }, entries: reported.entries })
      expect((await call(reader, 'fitness_summary')).recentTraining.completedWorkouts).toBe(afterCorrection.recentTraining.completedWorkouts - 1)



    } finally {
      for (const client of [reader, logger, programmer, foreign, exerciseLogger, corrector]) await client.close()
    }
  })

  test('external activity ambiguity and unknown-date reports read back without over-credit', async () => {
    const reader = await connect((await makeToken(ACTIVITY, { fitness: 'view' })).token)
    const logger = await connect((await makeToken(ACTIVITY, { fitness: 'apply' })).token)
    const corrector = await connect((await makeToken(ACTIVITY, { fitness: 'apply', fitnessHistory: 'apply' })).token)
    const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
    const period = { from: day, to: day }
    try {
      const initial = await call(reader, 'fitness_history', period)
      expect(initial.activities).toHaveLength(2)
      expect(initial.matches).toEqual([{ id: 'manual', candidates: ['imported'] }])
      expect((await call(reader, 'fitness_summary')).goals[0].coverage).toBe(1)
      const distinct = { revision: initial.revision, wid: initial.wid, requestId: 'review-distinct', operations: [{ kind: 'distinct-activity', id: 'manual', importedId: 'imported' }] }
      expect(await call(logger, 'log_fitness_history', distinct)).toHaveProperty('error')
      const receipt = await call(corrector, 'log_fitness_history', distinct)
      expect(receipt).toMatchObject({ action: 'history-batch', replayed: false })
      expect(await call(corrector, 'log_fitness_history', distinct)).toMatchObject({ replayed: true })
      expect((await call(reader, 'fitness_summary')).goals[0].coverage).toBe(2)
      const after = await call(reader, 'fitness_history', period)
      expect(after.matches).toEqual([])
      const undated = { revision: after.revision, wid: after.wid, requestId: 'unknown-activity', operations: [
        { kind: 'activity-range', sport: 'skateboard', count: 1, note: 'Synthetic report' },
        { kind: 'activity-range', sport: 'hike', count: 2, ...period },
      ] }
      expect(await call(logger, 'log_fitness_history', undated)).toMatchObject({ action: 'history-batch', replayed: false })
      const readback = await call(reader, 'fitness_history', period)
      expect(readback.activities).toHaveLength(2)
      expect(readback.activityRanges).toEqual(expect.arrayContaining([
        expect.objectContaining({ sport: 'skateboard', count: 1, note: 'Synthetic report', capturedVia: 'personal-hq' }),
        expect.objectContaining({ sport: 'hike', count: 2, ...period }),
      ]))
      expect(readback.activityRanges.find(row => row.sport === 'skateboard').from).toBeUndefined()
      expect((await call(reader, 'fitness_summary')).goals[0].coverage).toBe(2)
    } finally { for (const client of [reader, logger, corrector]) await client.close() }
  })

  test('stage review is scoped, uses independent calendar anchors and leaves the profile unchanged', async () => {
    const reader = await connect((await makeToken(REHAB, { fitness: 'view' })).token)
    const unrelated = await connect((await makeToken(REHAB, { workouts: 'view' })).token)
    const foreign = await connect((await makeToken(A, { fitness: 'view' })).token)
    const headers = { Cookie: cookie(REHAB) }
    const profile = async () => (await (await fetch(apiBase + '/api/data', { headers })).json()).state
    const args = {
      stages: [{ dailyId: 'daily', alternateId: 'alternate' }], stage: 1,
      startsOn: '2026-01-03', alternateStartsOn: '2026-01-03', cyclingStartsOn: '2026-01-04',
      day: '2026-01-04',
    }
    try {
      const before = await profile()
      expect((await reader.listTools()).tools.map(t => t.name)).toContain('review_rehab_stage')
      expect((await unrelated.listTools()).tools.map(t => t.name)).not.toContain('review_rehab_stage')
      const result = await call(reader, 'review_rehab_stage', args)
      expect(result).toMatchObject({ stage: 1, status: 'hold', medicalClearance: false, applied: false })
      expect(result.days.slice(0, 3)).toEqual([
        { date: '2026-01-04', routineIds: ['daily'], cycling: true },
        { date: '2026-01-05', routineIds: ['daily', 'alternate'], cycling: false },
        { date: '2026-01-06', routineIds: ['daily'], cycling: true },
      ])
      expect(result.blockers).toContain('week-not-elapsed')
      expect(await call(reader, 'review_rehab_stage', { ...args, alternateStartsOn: '2026-01-06' })).toHaveProperty('error')
      expect(await call(foreign, 'review_rehab_stage', args)).toHaveProperty('error')
      expect(await call(unrelated, 'review_rehab_stage', args)).toHaveProperty('error')
      expect(await profile()).toEqual(before)
    } finally {
      for (const client of [reader, unrelated, foreign]) await client.close()
    }
  })

  test('persisted programme is visible through authenticated summary and survives a legacy write', async () => {
    const headers = { Cookie: cookie(REHAB), 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }
    const state = (await (await fetch(apiBase + '/api/data', { headers })).json()).state
    const now = Date.now(), day = new Date(now).toISOString().slice(0, 10)
    recordCoachEvent(state, { kind: 'prescription', id: 'calendar', at: now, value: { exercises: {}, validUntil: now + 86400000,
      programme: { timeZone: 'UTC', effectiveOn: day, activeStage: 'one', activationId: 'activation', source: 'Synthetic', hold: false,
        stages: [{ id: 'one', label: 'Stage one', blocks: [{ id: 'daily', label: 'Daily rehab', routineId: 'daily', cadence: 'daily', anchor: day, dose: null }] }] } } })
    const put = data => fetch(apiBase + '/api/data', { method: 'PUT', headers, body: JSON.stringify({ state: data, baseRev: data._rev, baseWid: data._wid }) })
    expect((await put(state)).status).toBe(200)
    const reader = await connect((await makeToken(REHAB, { fitness: 'view' })).token)
    try {
      const summary = await call(reader, 'fitness_summary')
      expect(summary.programme).toMatchObject({ stage: { label: 'Stage one' }, day, occurrences: [{ id: `calendar:activation:daily:${day}`, status: 'held' }] })
      expect(summary.programmeReview).toMatchObject({ status: 'hold', blockers: ['no-transition-rule'], applied: false })
      const beforeReview = stored(REHAB)
      expect(await call(reader, 'review_rehab_stage', {})).toMatchObject(summary.programmeReview)
      expect(stored(REHAB)).toEqual(beforeReview)
      const legacy = (await (await fetch(apiBase + '/api/data', { headers })).json()).state
      delete legacy.fitnessCoachEvents
      legacy.week = { 1: ['daily'] }
      expect((await put(legacy)).status).toBe(200)
      expect((await call(reader, 'fitness_summary')).programme).toEqual(summary.programme)
      expect(stored(REHAB).week[1]).toBeUndefined()
    } finally { await reader.close() }
  })

  test('calendar history links only verified actuals and preserves misses and separate reports', async () => {
    const reader = await connect((await makeToken(CALENDAR, { fitness: 'view' })).token)
    const logger = await connect((await makeToken(CALENDAR, { fitness: 'apply' })).token)
    const corrector = await connect((await makeToken(CALENDAR, { fitness: 'apply', fitnessHistory: 'apply' })).token)
    const from = new Date(Date.now() - 86400000).toISOString().slice(0, 10), to = new Date().toISOString().slice(0, 10)
    const range = { from, to }
    const link = ({ id, revisionId, activationId, blockId, day }) => ({ id, revisionId, activationId, blockId, day })
    try {
      const initial = await call(reader, 'fitness_history', range)
      const oldDaily = initial.calendarOccurrences.find(o => o.day === from && o.blockId === 'daily')
      const oldCycle = initial.calendarOccurrences.find(o => o.day === from && o.blockId === 'cycle')
      expect(oldDaily.status).toBe('missed')
      expect(oldCycle.status).toBe('missed')
      const operations = [{ kind: 'calendar-attribution', occurrence: link(oldDaily), record: 'workout', recordId: 'old-calendar-actual', exerciseId: '0025' },
        { kind: 'calendar-attribution', occurrence: link(oldCycle), record: 'activity', recordId: 'm-cycle' }]
      const write = { revision: initial.revision, wid: initial.wid, requestId: 'calendar-link', operations }
      expect((await call(logger, 'log_fitness_history', write)).error).toBeTruthy()
      const receipt = await call(corrector, 'log_fitness_history', write)
      expect(receipt.error).toBeUndefined()
      expect((await call(corrector, 'log_fitness_history', write)).replayed).toBe(true)
      const fresh = await call(reader, 'fitness_history', range)
      expect(fresh.calendarOccurrences.find(o => o.id === oldDaily.id)).toMatchObject({ status: 'completed', exercises: [{ completedRows: 2 }] })
      expect(fresh.calendarOccurrences.find(o => o.id === oldCycle.id)).toMatchObject({ status: 'completed', actualMinutes: 10 })
      const today = fresh.calendarOccurrences.find(o => o.day === to)
      const report = await call(logger, 'log_fitness_history', { revision: fresh.revision, wid: fresh.wid, requestId: 'calendar-report', operations: [{ kind: 'calendar-rehab', occurrence: link(today), status: 'complete' }] })
      expect(report.error).toBeUndefined()
      const summary = await call(reader, 'fitness_summary')
      expect(summary.programme.occurrences[0]).toMatchObject({ status: 'held', reportedStatus: 'complete', exercises: [{ completedRows: 0 }] })
      expect((await call(reader, 'recommend_workout', { day: to, minutes: 15 })).workout.entries).toEqual([])
    } finally { await Promise.all([reader.close(), logger.close(), corrector.close()]) }
  })

  test('authorised transition commits once on exact native sync; read tools never apply', async () => {
    const reader = await connect((await makeToken(TRANSITION, { fitness: 'view' })).token)
    const headers = { Cookie: cookie(TRANSITION), 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }
    try {
      const review = await call(reader, 'review_rehab_stage', {})
      expect(review).toMatchObject({ status: 'ready-for-stage-review', applied: false })
      expect(stored(TRANSITION).fitnessCoachEvents.filter(event => event.kind === 'prescription')).toHaveLength(1)
      const state = (await (await fetch(apiBase + '/api/data', { headers })).json()).state
      const body = JSON.stringify({ state, baseRev: state._rev, baseWid: state._wid, trainerSync: true, stamped: true })
      const puts = await Promise.all([1, 2].map(() => fetch(apiBase + '/api/data', { method: 'PUT', headers, body })))
      expect(puts.map(result => result.status).sort()).toEqual([200, 409])
      expect(stored(TRANSITION).fitnessCoachEvents.filter(event => event.kind === 'prescription')).toHaveLength(2)
      expect((await call(reader, 'fitness_summary')).programme.stage.id).toBe('two')
      expect((await reader.listTools()).tools.map(tool => tool.name)).not.toContain('propose_stage_transition')
    } finally { await reader.close() }
  })

  test('fourteen-day native offline actual, connector edits and retry converge on one authorised stage', async () => {
    const reader = await connect((await makeToken(FORTNIGHT, { fitness: 'view' })).token)
    const corrector = await connect((await makeToken(FORTNIGHT, { fitness: 'apply', fitnessHistory: 'apply' })).token)
    const headers = { Cookie: cookie(FORTNIGHT), 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }
    const get = async () => (await (await fetch(apiBase + '/api/data', { headers })).json()).state
    const put = state => fetch(apiBase + '/api/data', { method: 'PUT', headers, body: JSON.stringify({ state, baseRev: state._rev, baseWid: state._wid, trainerSync: true, stamped: true }) })
    try {
      const now = Date.now(), day = new Date(now).toISOString().slice(0, 10), previous = new Date(now - 86400000).toISOString().slice(0, 10)
      const local = await get()
      expect((await call(reader, 'review_rehab_stage', {})).status).toBe('hold')
      const at = Date.parse(previous + 'T08:00:00Z')
      local.workouts.push({ id: 'offline-last-dose', d: previous, start: at, end: at + 1000, entries: [{ id: '0025', target: { mode: 'reps', calendarOccurrence: { id: `program:activation:daily:${previous}`, revisionId: 'program', activationId: 'activation', blockId: 'daily', day: previous } }, sets: [{ done: true, r: 5, w: 10 }, { done: true, r: 5, w: 10 }] }] })
      recordCoachEvent(local, { id: 'offline-last-check', kind: 'checkIn', at, value: { pain: 0, swelling: 'same' } })
      recordCoachEvent(local, { id: 'current-check', kind: 'checkIn', at: now - 100, value: { pain: 0, swelling: 'same' } })
      const initial = await call(reader, 'fitness_summary', { day, minutes: 15 })
      expect(initial.freshness.deviceEvidence).toBe('unknown')
      const report = { revision: initial.revision, wid: initial.wid, requestId: 'fortnight-uncertain', operations: [{ kind: 'activity-range', sport: 'hike', count: 1 }] }
      expect(await call(corrector, 'log_fitness_history', report)).toMatchObject({ replayed: false })
      expect(await call(corrector, 'log_fitness_history', report)).toMatchObject({ replayed: true })
      expect((await put(local)).status).toBe(409)
      const remote = await get()
      const merged = mergeStates(remote, local)
      expect(merged.fitnessCoachEvents.map(event => event.id)).toContain("offline-last-check")
      merged._rev = remote._rev; merged._wid = remote._wid
      expect((await put(merged)).status).toBe(200)
      const synced = await get()
      expect(synced.fitnessCoachEvents.map(event => event.id)).toContain("offline-last-check")
      const after = await call(reader, 'fitness_summary', { day, minutes: 15 })
      const native = todaySnapshot(synced, { now: after.serverTime, day, minutes: 15 })
      expect(after.today).toEqual(JSON.parse(JSON.stringify(native)))
      expect(after.today.goals[0]).toMatchObject({ metric: 'sessions', minimumRemaining: 0 })
      expect(after.today.goals[0].coverage).toBeGreaterThan(0)
      expect(after.today.goals[1].participation.length).toBeGreaterThan(0)
      expect(after.today.transition, JSON.stringify(after.today.programmeReview)).toMatchObject({ fromStage: 'one', toStage: 'two' })
      expect(synced.workouts).toHaveLength(14)
      const correction = { revision: after.revision, wid: after.wid, requestId: 'fortnight-correction', operations: [{ kind: 'classify-evidence', record: 'workout', id: 'offline-last-dose', classification: 'invalid', reason: 'Synthetic correction' }] }
      expect(await call(corrector, 'log_fitness_history', correction)).toMatchObject({ replayed: false })
      expect(await call(corrector, 'log_fitness_history', correction)).toMatchObject({ replayed: true })
      const corrected = await call(reader, 'fitness_summary', { day, minutes: 15 })
      expect(corrected.today.programme.status).toBe('held')
      expect((await get()).fitnessCoachEvents.filter(event => event.kind === 'prescription')).toHaveLength(2)
      const legacy = await get()
      delete legacy.fitnessCoachEvents
      expect((await put(legacy)).status).toBe(200)
      const legacyReadback = await get()
      expect(legacyReadback.fitnessCoachEvents.filter(event => event.kind === 'prescription')).toHaveLength(2)
      expect(legacyReadback.fitnessCoachEvents.find(event => event.value?.transition).value.exercises).toEqual({})
      expect((await call(reader, 'fitness_summary')).today.programme.status).toBe('held')
      const reset = await get()
      reset.resetAt = Date.now()
      reset.fitnessCoachEvents = []
      expect((await put(reset)).status).toBe(200)
      expect((await call(corrector, 'log_fitness_history', correction)).error).toBeTruthy()
      expect((await get()).fitnessCoachEvents.filter(event => event.kind === 'prescription')).toHaveLength(0)
    } finally { await Promise.all([reader.close(), corrector.close()]) }
  })

  test('explicit stage proposal requires exact owner sync acknowledgement and signed connector binding', async () => {
    const review = (uid, body) => fetch(apiBase + '/api/personal-hq/review', { method: 'POST',
      headers: { Cookie: cookie(uid), 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const programmer = await connect((await makeToken(APPROVAL, { fitness: 'view', fitnessProgram: 'apply' })).token)
    const foreign = await connect((await makeToken(APPROVAL, { fitness: 'view', fitnessProgram: 'apply' })).token)
    try {
      const summary = await call(programmer, 'fitness_summary')
      const change = await call(programmer, 'propose_stage_transition', { revision: summary.revision, wid: summary.wid,
        change: { kind: 'stage-transition', revisionId: 'program', nextStage: 'two' } })
      const shown = await (await review(APPROVAL, { proposal: change.proposal, action: 'preview' })).json()
      expect(shown.after.stage).toBe('two')
      expect((await review(APPROVAL, { proposal: change.proposal, action: 'approve', reviewId: shown.reviewId })).status).toBe(400)
      const signed = await (await review(APPROVAL, { proposal: change.proposal, action: 'approve', reviewId: shown.reviewId,
        stageSync: { revision: shown.revision, wid: shown.wid } })).json()
      expect(signed.approval).toBeTruthy()
      expect((await foreign.callTool({ name: 'apply_stage_transition', arguments: { revision: summary.revision, approval: signed.approval } })).isError).toBe(true)
      expect((await call(programmer, 'apply_stage_transition', { revision: summary.revision, approval: signed.approval })).error).toBeUndefined()
      expect((await call(programmer, 'fitness_summary')).programme.stage.id).toBe('two')
    } finally { await Promise.all([programmer.close(), foreign.close()]) }
  })

  test('no token, a junk one or a paired session: 401 with a Bearer challenge', async () => {
    for (const h of [{}, { Authorization: 'Bearer ogt_nope' }, { Authorization: 'Bearer ' + session(A) }, { Authorization: 'Bearer ogt_' + 'a'.repeat(43) }]) {
      const r = await post(h)
      expect(r.status).toBe(401)
      expect(r.headers.get('www-authenticate')).toMatch(/^Bearer /)
    }
    const { token } = await makeToken(A, { workouts: 'view' })
    expect((await post({ Authorization: 'Bearer ' + token, Origin: 'https://evil.example' })).status).toBe(403)
    expect((await fetch(mcpUrl, { headers: { Authorization: 'Bearer ' + token } })).status).toBe(405)
    expect((await fetch(mcpUrl.replace('/mcp', '/mcp/health'))).status).toBe(200)
  })

  test('with the public origin known, the 401 points Claude and ChatGPT at the OAuth discovery (coach-146)', async () => {
    const { createMcpHandler } = await import('../src/http.js')
    const handle = createMcpHandler({ apiUrl: apiBase, allowedOrigins: [], publicOrigin: 'https://gym.example.com' })
    const srv = http.createServer((req, res) => handle(req, res))
    await new Promise(r => srv.listen(0, '127.0.0.1', r))
    try {
      const r = await fetch(`http://127.0.0.1:${srv.address().port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
      expect(r.status).toBe(401)
      expect(r.headers.get('www-authenticate')).toContain('resource_metadata="https://gym.example.com/.well-known/oauth-protected-resource/mcp"')
    } finally { srv.close() }
  })

  test('a read-only token lists read tools of its categories and reads its own profile', async () => {
    const { token } = await makeToken(A, { workouts: 'view' })
    const client = await connect(token)
    const names = (await client.listTools()).tools.map(t => t.name).sort()
    expect(names).toEqual(['estimate_1rm', 'get_workout', 'list_favourites', 'list_workouts', 'muscle_balance', 'search_exercises'])
    const w = await call(client, 'list_workouts')
    expect(JSON.stringify(w)).toContain('Ana day')
    expect(JSON.stringify(w)).not.toContain('Bo day')
    // A tool it was not given is not there to call.
    const r = await client.callTool({ name: 'log_workout', arguments: { exercises: [{ exercise: 'squat', sets: [{ reps: 5 }] }] } }).catch(e => ({ thrown: e.message }))
    expect(JSON.stringify(r)).toMatch(/not found|Tool log_workout/i)
    await client.close()
  })

  test('two tokens, two profiles, never crossed', async () => {
    const a = await connect((await makeToken(A, { plans: 'view' })).token)
    const b = await connect((await makeToken(B, { plans: 'view' })).token)
    const [ra, rb] = await Promise.all([call(a, 'list_routines'), call(b, 'list_routines')])
    expect(ra.routines[0].name).toBe('Ana push')
    expect(rb.routines[0].name).toBe('Bo push')
    await a.close(); await b.close()
  })

  test('plans at apply: create, update over the exact revision, delete with confirm, and nothing else', async () => {
    const { token } = await makeToken(A, { plans: 'apply', workouts: 'view' })
    const client = await connect(token)
    const names = (await client.listTools()).tools.map(t => t.name)
    expect(names).toEqual(expect.arrayContaining(['create_routine', 'update_routine', 'delete_routine', 'list_routines']))
    expect(names).not.toContain('log_workout')

    const made = await call(client, 'create_routine', { name: 'Legs', exercises: [{ exercise: 'squat', sets: 5, reps: 5, weight: 100 }, { exercise: 'plank', seconds: 60 }], weekdays: ['thursday'] })
    expect(made.saved).toBe(true)
    const id = made.routine.id
    expect(made.routine.weekdays).toEqual(['thursday'])
    let S = stored(A)
    expect(S.routines.map(r => r.name)).toEqual(['Ana push', 'Legs'])
    expect(S.week[4]).toEqual([id])
    expect(S.coach.chat[0].text).toBe('private')
    expect(S.workouts).toHaveLength(1)

    const got = await call(client, 'get_routine', { routine_id: 'r1' })
    expect(got.revision).toBe(S._rev)
    // Something else writes in between: the confirmed edit is refused, not retried.
    const put = await fetch(apiBase + '/api/data', { method: 'PUT', headers: { Cookie: cookie(A), 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: JSON.stringify({ state: { ...S, restSec: 90 }, baseRev: S._rev }) })
    expect(put.status).toBe(200)
    const stale = await call(client, 'update_routine', { routine_id: 'r1', exercises: [{ exercise: '0025', sets: 5 }], expected_revision: got.revision })
    expect(stale).toMatchObject({ saved: false, conflict: true })
    expect(stored(A).routines[0].ex[0].sets).toBe(3)
    const fresh = await call(client, 'get_routine', { routine_id: 'r1' })
    const ok = await call(client, 'update_routine', { routine_id: 'r1', exercises: [{ exercise: '0025', sets: 5 }], expected_revision: fresh.revision })
    expect(ok.saved).toBe(true)
    expect(stored(A).routines[0].ex[0]).toMatchObject({ id: '0025', sets: 5, reps: 5, weight: 100, restSec: 180 })

    const del = await call(client, 'delete_routine', { routine_id: id, confirm: true, expected_revision: ok.revision })
    expect(del.saved).toBe(true)
    S = stored(A)
    expect(S.routines.map(r => r.id)).toEqual(['r1'])
    expect(S.week[4]).toBeUndefined()
    // The other profile never moved.
    expect(stored(B).routines).toHaveLength(1)
    await client.close()
  })

  test('plans at apply: create_exercise and create_custom make the user\'s own, folders hold over the token route', async () => {
    const { token } = await makeToken(A, { plans: 'apply' })
    const client = await connect(token)
    expect((await client.listTools()).tools.map(t => t.name)).toContain('create_exercise')
    const preview = await call(client, 'create_exercise', { name: 'Tindeq half crimp pull', body_part: 'lower arms', dry_run: true })
    expect(preview).toMatchObject({ saved: false, dry_run: true, would_save: { exercise: { name: 'Tindeq half crimp pull' } } })
    expect(stored(A).customEx || []).toHaveLength(0)
    const made = await call(client, 'create_exercise', { name: 'Tindeq half crimp pull', body_part: 'lower arms' })
    expect(made.saved).toBe(true)
    const workoutsBefore = stored(A).workouts.length
    const r = await call(client, 'create_routine', { name: 'Climb', folder: 'Board', exercises: [{ exercise: made.exercise.id, seconds: 10 }, { exercise: 'Frob row', create_custom: true, body_part: 'back' }] })
    expect(r.saved).toBe(true)
    expect(r.new_custom_exercises.map(c => c.name)).toEqual(['Frob row'])
    let S = stored(A)
    expect(S.customEx.map(c => c.n)).toEqual(['Tindeq half crimp pull', 'Frob row'])
    expect(S.workouts).toHaveLength(workoutsBefore)
    expect(S.routines.find(x => x.id === r.routine.id).folder).toBe('Board')
    const out = await call(client, 'update_routine', { routine_id: r.routine.id, folder: '' })
    expect(out.saved).toBe(true)
    S = stored(A)
    expect(S.routines.find(x => x.id === r.routine.id).folder).toBe('')
    await client.close()
  })

  test('body weight at apply: log_bodyweight goes through the token route, and nothing else is offered', async () => {
    const { token } = await makeToken(B, { bodyweight: 'apply' })
    const client = await connect(token)
    const names = (await client.listTools()).tools.map(t => t.name)
    expect(names).toContain('log_bodyweight')
    expect(names).not.toContain('log_workout')
    const before = stored(B)
    const r = await call(client, 'log_bodyweight', { weight: 81.2, date: '2026-10-20', time: '07:05', confirmed: true })
    expect(r.saved).toBe(true)
    const S = stored(B)
    const day = S.bodyweight.find(b => b.d === '2026-10-20')
    expect(day.w).toBe(81.2)
    expect(day.ins.map(x => x.at)).toEqual(['07:05'])
    expect(S.workouts).toEqual(before.workouts)
    expect(S.coach.chat[0].text).toBe('private')
    await client.close()
  })

  test('workouts at apply: log_workout goes through the token route', async () => {
    const { token } = await makeToken(B, { workouts: 'apply' })
    const client = await connect(token)
    const r = await call(client, 'log_workout', { date: '2026-10-20', exercises: [{ exercise: 'dumbbell curl', sets: [{ reps: 12, weight: 12 }] }] })
    expect(r.logged).toBe(true)
    const S = stored(B)
    expect(S.workouts).toHaveLength(2)
    expect(S.routines[0].name).toBe('Bo push')
    expect(S.coach.chat[0].text).toBe('private')
    await client.close()
  })

  test('a body over 1 MB gets its 413, not a reset connection', async () => {
    const r = await fetch(mcpUrl, { method: 'POST', headers: { Authorization: 'Bearer ogt_' + 'a'.repeat(43), 'Content-Type': 'application/json' }, body: JSON.stringify({ pad: 'x'.repeat(1.5 * 1024 * 1024) }) })
    expect(r.status).toBe(413)
  })

  test('a revoked token is turned away on its next request', async () => {
    const { token, id } = await makeToken(A, { workouts: 'view' })
    const client = await connect(token)
    expect((await call(client, 'list_workouts')).workouts).toBeTruthy()
    const rv = await fetch(apiBase + '/api/tokens/revoke', { method: 'POST', headers: { Cookie: cookie(A), 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })
    expect((await rv.json()).revoked).toBe(1)
    expect((await post({ Authorization: 'Bearer ' + token })).status).toBe(401)
    await client.close().catch(() => {})
  })
})
