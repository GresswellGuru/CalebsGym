/* Scoped tokens end to end (tokens.js, docs/API_TOKENS.md), against the real server.js in a child:
   made and revoked with a session, shown once, reaching only /api/token/*, reading and writing
   only their scopes, over the exact revision, never another profile, and ending with revoke,
   "sign out everywhere", a disabled account and the account's delete. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { boundPort } from './helpers.mjs';

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = crypto.randomBytes(32).toString('hex');
function mintSession(uid, sv = 0) {
  const payload = `${uid}:${Date.now() + 86400000}:${sv}:c`;
  return payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
}
const USERS = [
  { id: 'u_t_1', name: 'One', created: new Date().toISOString() },
  { id: 'u_t_2', name: 'Two', created: new Date().toISOString() }
];
const STATE = uid => ({
  _rev: 3, unit: 'kg', weekStart: 1,
  workouts: [{ id: 'w1', d: '2026-11-01', name: uid, start: 1, end: 2, entries: [] }],
  routines: [{ id: 'r1', name: 'Push', ex: [{ id: '0025', sets: 3, reps: 8 }] }], week: { 1: ['r1'] },
  bodyweight: [{ d: '2026-11-01', w: 80 }], measurements: [{ d: '2026-11-01', waist: 80 }],
  dayPhotos: { ['a'.repeat(64)]: { d: '2026-11-01', m: { hash: 'a'.repeat(64), mime: 'image/jpeg' } } },
  coach: { chat: [{ role: 'user', text: 'private' }] }, customEx: [],
  gymCards: [{ id: 'g1', label: 'My gym', value: 'MEMBER-0001234', fmt: 'code128' }], lastGymCardId: 'g1'
});

async function startServer(t, env = {}, clock = false) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-tokens-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({ users: USERS, creds: [], subs: [], invites: [] }));
  for (const u of USERS) fs.writeFileSync(path.join(dataDir, `state-${u.id}.json`), JSON.stringify(STATE(u.id)));
  const child = spawn(process.execPath, [...(clock ? ['--import', './test/fake-clock.mjs'] : []), 'server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe', ...(clock ? ['ipc'] : [])],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'http://localhost:8080', RP_ID: 'localhost', ADMIN_UIDS: 'u_t_1', ...env }
  });
  const h = { log: '', dataDir };
  child.stdout.on('data', d => h.log += d);
  child.stderr.on('data', d => h.log += d);
  if (clock) h.setTime = async now => {
    const ack = once(child, 'message');
    child.send({ now });
    const [message] = await ack;
    assert.equal(message.now, now);
  };
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  h.api = `http://127.0.0.1:${await boundPort(child, () => h.log)}`;
  h.call = async (method, p, { headers = {}, body } = {}) => {
    const r = await fetch(h.api + p, { method, headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
  };
  return h;
}
const page = (uid, sv) => ({ Cookie: `gymsid=${mintSession(uid, sv)}`, 'Sec-Fetch-Site': 'same-origin' });
const bearer = tok => ({ Authorization: 'Bearer ' + tok });

test('made with a session, shown once, listed without the secret, refused without one', async t => {
  const h = await startServer(t);
  assert.equal((await h.call('POST', '/api/tokens', { body: { scopes: { workouts: 'view' } } })).status, 401);
  assert.equal((await h.call('POST', '/api/tokens', { headers: { ...page('u_t_1'), 'Sec-Fetch-Site': 'cross-site' }, body: { scopes: { workouts: 'view' } } })).status, 403, 'another site cannot mint one');
  assert.equal((await h.call('POST', '/api/tokens', { headers: page('u_t_1'), body: { scopes: {} } })).body.code, 'nothing-granted');
  const made = await h.call('POST', '/api/tokens', { headers: page('u_t_1'), body: { name: 'Claude', scopes: { workouts: 'view', plans: 'apply' }, days: 30 } });
  assert.equal(made.status, 200);
  assert.match(made.body.token, /^ogt_/);
  const list = await h.call('GET', '/api/tokens', { headers: page('u_t_1') });
  assert.equal(list.body.tokens.length, 1);
  assert.equal(list.body.tokens[0].name, 'Claude');
  assert.ok(!JSON.stringify(list.body).includes(made.body.token.slice(4)), 'the list never carries the token');
  const db = fs.readFileSync(path.join(h.dataDir, 'db.json'), 'utf8');
  assert.ok(!db.includes(made.body.token.slice(4)), 'db.json holds only its hash');
  assert.equal((await h.call('GET', '/api/tokens', { headers: page('u_t_2') })).body.tokens.length, 0, "another profile's list is its own");
  // A token cannot make or list tokens: those are session routes.
  assert.equal((await h.call('GET', '/api/tokens', { headers: bearer(made.body.token) })).status, 401);
  assert.equal((await h.call('POST', '/api/tokens', { headers: bearer(made.body.token), body: { scopes: { workouts: 'apply' } } })).status, 401);
  // The activity log says so, never with the token.
  assert.match(fs.readFileSync(path.join(h.dataDir, 'audit.log'), 'utf8'), /auth\.token\.create/);
  assert.ok(!fs.readFileSync(path.join(h.dataDir, 'audit.log'), 'utf8').includes(made.body.token.slice(4)));
  // And the sharing log of the profile.
  const share = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'share', 'u_t_1.json'), 'utf8'));
  assert.equal(share.log.at(-1).ev, 'token.create');
  assert.equal(share.log.at(-1).peer.name, 'Claude');
});

test('a token is no session: every other route refuses it', async t => {
  const h = await startServer(t);
  const { body: { token } } = await h.call('POST', '/api/tokens', { headers: page('u_t_1'), body: { scopes: { workouts: 'apply', plans: 'apply', bodyweight: 'apply', measurements: 'apply', notes: 'view' } } });
  for (const [m, p, body] of [['GET', '/api/me'], ['GET', '/api/data'], ['GET', '/api/data/rev'], ['PUT', '/api/data', { state: { unit: 'lb' } }],
    ['GET', '/api/admin/users'], ['POST', '/api/logout/all'], ['POST', '/api/pair/create'], ['GET', '/api/account/passkeys'],
    ['POST', '/api/watch/pair'], ['GET', '/api/sharing'], ['POST', '/api/account/delete', { name: 'One' }]]) {
    const r = await h.call(m, p, { headers: bearer(token), body });
    assert.ok([401, 404].includes(r.status), `${m} ${p} answered ${r.status}`);
  }
  const S = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'state-u_t_1.json'), 'utf8'));
  assert.equal(S.unit, 'kg', 'nothing was written');
});

test('reads only its categories, writes only its keys, over the exact revision, on its own profile', async t => {
  const h = await startServer(t);
  const mk = async (uid, scopes) => (await h.call('POST', '/api/tokens', { headers: page(uid), body: { scopes } })).body.token;
  const ro = await mk('u_t_1', { workouts: 'view' });
  const plans = await mk('u_t_1', { plans: 'apply', workouts: 'view' });
  const other = await mk('u_t_2', { workouts: 'apply' });

  const me = await h.call('GET', '/api/token/me', { headers: bearer(plans) });
  assert.equal(me.body.user.id, 'u_t_1');
  assert.deepEqual(me.body.token.scopes, { workouts: 'view', plans: 'apply', bodyweight: 'off', measurements: 'off', notes: 'off', fitness: 'off', fitnessProgram: 'off', fitnessHistory: 'off', fitnessEdits: 'off' });

  const r = await h.call('GET', '/api/token/data', { headers: bearer(ro) });
  assert.equal(r.status, 200);
  assert.equal(r.body.rev, 3);
  assert.ok(r.body.state.workouts && r.body.state.unit);
  for (const k of ['routines', 'bodyweight', 'measurements', 'dayPhotos', 'coach', 'gymCards', 'lastGymCardId']) assert.equal(k in r.body.state, false, k);
  assert.equal(r.body.state.workouts[0].name, 'u_t_1');
  // A uid anywhere in the request changes nothing: the token names the profile.
  const sneaky = await h.call('GET', '/api/token/data?uid=u_t_2', { headers: { ...bearer(ro), Cookie: `gymsid=${mintSession('u_t_2')}` } });
  assert.equal(sneaky.body.state.workouts[0].name, 'u_t_1');
  assert.equal((await h.call('GET', '/api/token/data', { headers: bearer(other) })).body.state.workouts[0].name, 'u_t_2');
  assert.equal((await h.call('GET', '/api/token/data/rev', { headers: bearer(ro) })).body.rev, 3);

  // A read-only token writes nothing.
  const w0 = await h.call('PUT', '/api/token/data', { headers: bearer(ro), body: { state: { workouts: [] }, baseRev: 3 } });
  assert.equal(w0.status, 403);
  assert.equal(w0.body.code, 'scope');
  // No blind writes.
  assert.equal((await h.call('PUT', '/api/token/data', { headers: bearer(plans), body: { state: { routines: [] } } })).body.code, 'base-rev');
  // A key outside the scope, changed: refused, nothing saved.
  const p0 = await h.call('GET', '/api/token/data', { headers: bearer(plans) });
  const sent = { ...p0.body.state, routines: [...p0.body.state.routines, { id: 'r2', name: 'Pull', ex: [] }], week: { 1: ['r1'], 3: ['r2'] } };
  const bad = await h.call('PUT', '/api/token/data', { headers: bearer(plans), body: { state: { ...sent, workouts: [] }, baseRev: p0.body.rev } });
  assert.equal(bad.status, 403);
  assert.equal(JSON.parse(fs.readFileSync(path.join(h.dataDir, 'state-u_t_1.json'), 'utf8'))._rev, 3);
  // The same without it: saved, the rest of the profile untouched.
  const ok = await h.call('PUT', '/api/token/data', { headers: bearer(plans), body: { state: sent, baseRev: p0.body.rev, baseWid: p0.body.wid } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.rev, 4);
  const S = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'state-u_t_1.json'), 'utf8'));
  assert.deepEqual(S.routines.map(x => x.id), ['r1', 'r2']);
  assert.deepEqual(S.week[3], ['r2']);
  assert.equal(S.coach.chat[0].text, 'private');
  assert.ok(S.dayPhotos['a'.repeat(64)]);
  assert.equal(S.bodyweight.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(h.dataDir, 'state-u_t_2.json'), 'utf8')).routines.length, 1, 'the other profile is untouched');
  // An old revision: 409 with the current scoped document, nothing written.
  const stale = await h.call('PUT', '/api/token/data', { headers: bearer(plans), body: { state: { ...sent, routines: [] }, baseRev: 3 } });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.rev, 4);
  assert.equal('coach' in stale.body.state, false);
  // The sharing log shows the write and the look.
  const log = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'share', 'u_t_1.json'), 'utf8')).log;
  assert.ok(log.some(e => e.ev === 'token.write' && e.cat === 'plans'));
  assert.ok(log.some(e => e.ev === 'access' && e.actor.kind === 'token' && e.cat === 'workouts'));
});

test('revoke, sign out everywhere, a disabled and a deleted account all end a token', async t => {
  const h = await startServer(t);
  const mk = async uid => (await h.call('POST', '/api/tokens', { headers: page(uid), body: { scopes: { workouts: 'view' } } })).body;
  const a = await mk('u_t_1');
  const b = await mk('u_t_1');
  const ok = tok => h.call('GET', '/api/token/me', { headers: bearer(tok) }).then(r => r.status);
  assert.equal(await ok(a.token), 200);
  // Revoke one: it stops at once; the other keeps working. Another profile cannot revoke it.
  assert.equal((await h.call('POST', '/api/tokens/revoke', { headers: page('u_t_2'), body: { id: b.id } })).body.revoked, 0);
  assert.equal((await h.call('POST', '/api/tokens/revoke', { headers: page('u_t_1'), body: { id: a.id } })).body.revoked, 1);
  const refused = await h.call('GET', '/api/token/me', { headers: bearer(a.token) });
  assert.equal(refused.status, 401);
  assert.match(refused.headers.get('www-authenticate'), /invalid_token/);
  assert.equal(await ok(b.token), 200);
  // Sign out everywhere ends the rest.
  assert.equal((await h.call('POST', '/api/logout/all', { headers: page('u_t_1') })).status, 200);
  assert.equal(await ok(b.token), 401);
  assert.equal((await h.call('GET', '/api/tokens', { headers: page('u_t_1', 1) })).body.tokens.length, 0);
  // Disabled by an admin: refused; enabled again: back.
  const c = await mk('u_t_2');
  assert.equal(await ok(c.token), 200);
  assert.equal((await h.call('POST', '/api/admin/user/disable', { headers: page('u_t_1', 1), body: { id: 'u_t_2', disabled: true } })).status, 200);
  assert.equal(await ok(c.token), 401);
  assert.equal((await h.call('POST', '/api/admin/user/disable', { headers: page('u_t_1', 1), body: { id: 'u_t_2', disabled: false } })).status, 200);
  assert.equal(await ok(c.token), 200);
  // Deleted: gone with the account.
  assert.equal((await h.call('POST', '/api/admin/user/delete', { headers: page('u_t_1', 1), body: { id: 'u_t_2' } })).status, 200);
  assert.equal(await ok(c.token), 401);
  assert.ok(!fs.readFileSync(path.join(h.dataDir, 'db.json'), 'utf8').includes('u_t_2"'), 'no token row of the deleted account is left');
});

test('rate limited per token, and API_TOKENS=off takes the routes away', async t => {
  const h = await startServer(t, { TOKEN_READS_PER_MIN: '3', TOKEN_WRITES_PER_HOUR: '1' });
  const { body: { token } } = await h.call('POST', '/api/tokens', { headers: page('u_t_1'), body: { scopes: { bodyweight: 'apply' } } });
  for (let i = 0; i < 3; i++) assert.equal((await h.call('GET', '/api/token/data/rev', { headers: bearer(token) })).status, 200);
  const r = await h.call('GET', '/api/token/data', { headers: bearer(token) });
  assert.equal(r.status, 429);
  assert.ok(+r.headers.get('retry-after') > 0);
  // Writes have their own budget (a fresh token: every request spends the minute's too).
  const { body: { token: wtok } } = await h.call('POST', '/api/tokens', { headers: page('u_t_1'), body: { scopes: { bodyweight: 'apply' } } });
  const S = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'state-u_t_1.json'), 'utf8'));
  const w = n => h.call('PUT', '/api/token/data', { headers: bearer(wtok), body: { state: { bodyweight: [...S.bodyweight, { d: '2026-11-0' + n, w: 79 }] }, baseRev: S._rev + (n - 2) } });
  assert.equal((await w(2)).status, 200);
  assert.equal((await w(3)).status, 429);

  const off = await startServer(t, { API_TOKENS: 'off' });
  assert.equal((await off.call('GET', '/api/tokens', { headers: page('u_t_1') })).status, 404);
  assert.equal((await off.call('GET', '/api/token/me', { headers: bearer(token) })).status, 404);
  const cfg = await off.call('GET', '/api/config', { headers: page('u_t_1') });
  assert.equal(cfg.body.api_tokens, undefined);
  assert.equal((await h.call('GET', '/api/config', { headers: page('u_t_1') })).body.api_tokens, true);
  assert.equal((await h.call('GET', '/api/config')).body.api_tokens, undefined, 'not for a stranger');
});

test('Personal HQ scope captures an activity once without granting arbitrary profile writes', async t => {
  const h = await startServer(t);
  const token = async level => (await h.call('POST', '/api/tokens', {
    headers: page('u_t_1'), body: { name: 'Synthetic HQ', scopes: { fitness: level } }
  })).body.token;
  const read = bearer(await token('view'));
  const write = bearer(await token('apply'));
  const route = '/api/token/personal-hq';
  const body = { action: 'activity', requestId: 'ride-1', revision: 3, activity: { d: '2026-11-01', sport: 'ride', min: 30 } };
  assert.equal((await h.call('POST', route, { headers: read, body })).status, 403);
  const first = await h.call('POST', route, { headers: write, body });
  assert.equal(first.status, 200);
  const retry = await h.call('POST', route, { headers: write, body });
  assert.equal(retry.body.replayed, true);
  assert.equal(retry.body.id, first.body.id);
  assert.equal((await h.call('POST', route, { headers: write, body: { ...body, requestId: 'ride-2' } })).body.code, 'stale-revision');
  assert.equal((await h.call('POST', route, { headers: write, body: { ...body, activity: { ...body.activity, min: 35 } } })).body.code, 'idempotency-conflict');
  const profile = (await h.call('GET', '/api/data', { headers: page('u_t_1') })).body.state;
  assert.equal(Object.keys(profile.activities).length, 1);
  assert.equal(Object.values(profile.activities)[0].capturedVia, 'personal-hq');
  const raw = (await h.call('GET', '/api/token/data', { headers: write })).body.state;
  for (const key of ['unit', 'fitnessCoachEvents', 'workouts', 'activities']) assert.ok(!Object.hasOwn(raw, key));
  assert.equal((await h.call('PUT', '/api/token/data', { headers: write, body: {
    baseRev: profile._rev, state: { fitnessCoachEvents: [], workouts: [] }
  } })).status, 403);
});

test('an expired owner approval cannot apply a goal change', async t => {
  const h = await startServer(t, {}, true);
  const now = Date.now();
  await h.setTime(now);
  const owner = page('u_t_1');
  const initial = (await h.call('GET', '/api/data', { headers: owner })).body.state;
  initial.fitnessCoachEvents = [{ id: 'synthetic-goals', kind: 'goals', at: now - 1000, epoch: 0, parents: [],
    value: [{ exerciseIds: ['0025'], muscles: ['chest'], windowDays: 7, minimum: 1, ideal: 2, priority: 1 }] }];
  assert.equal((await h.call('PUT', '/api/data', { headers: owner, body: { state: initial, baseRev: initial._rev } })).status, 200);
  const made = await h.call('POST', '/api/tokens', { headers: owner, body: {
    name: 'Synthetic HQ goals', scopes: { fitness: 'view', fitnessProgram: 'apply' },
  } });
  assert.equal(made.status, 200);
  const headers = bearer(made.body.token);
  const endpoint = '/api/token/personal-hq';
  const snapshot = (await h.call('GET', endpoint, { headers })).body;
  const { revision, wid } = snapshot;
  const proposed = await h.call('POST', endpoint, { headers, body: {
    action: 'propose', revision, wid, change: { index: 0, ideal: 3 },
  } });
  assert.equal(proposed.status, 200);
  const { proposal, expiresAt } = proposed.body;
  const review = (action, reviewId) => h.call('POST', '/api/personal-hq/review', { headers: owner, body: { action, proposal, reviewId } });
  const preview = await review('preview');
  const approved = await review('approve', preview.body.reviewId);
  assert.equal(approved.status, 200);

  await h.setTime(expiresAt);
  assert.equal((await review('preview')).status, 403);
  const applied = await h.call('POST', endpoint, { headers, body: { action: 'apply', revision, approval: approved.body.approval } });
  assert.equal(applied.status, 403);
  assert.equal(applied.body.code, 'approval-expired');
  const current = (await h.call('GET', endpoint, { headers })).body;
  assert.equal(current.revision, revision);
  assert.equal(current.state.fitnessCoachEvents[0].value[0].ideal, 2);
});

test('retrospective weeks use historical rehab, preserve uncertain activity, and commit once', async t => {
  const h = await startServer(t);
  const owner = page('u_t_1');
  const start = Date.parse('2026-11-01T00:00:00Z');
  const day = 86400000;
  const from = '2026-11-01', to = '2026-11-07';
  const initial = (await h.call('GET', '/api/data', { headers: owner })).body.state;
  initial.workouts = [...(initial.workouts || []), { id: 'side-observation', d: '2026-11-05', start: start + 4 * day, end: start + 4 * day + 60000,
    entries: [{ id: '0025', sets: [{ sid: 'synthetic-side', w: 10, r: 10, done: true,
      sides: { L: { w: 10, r: 5, done: true, rangeOfMotionDeg: 75, movementQuality: 'Controlled' },
        R: { w: 10, r: 5, done: true, rangeOfMotionDeg: 90 } } }] }] }];
  const makeRule = id => ({ validUntil: start + 30 * day, exercises: {
    [id]: { minWorkRows: 2, maxRows: 2, maxKg: 10, maxReps: 8,
      rehab: { startsAt: start, intervalHours: 24, windowHours: 3, reps: 8 } }
  } });
  initial.fitnessCoachEvents = [
    { kind: 'prescription', id: 'original', epoch: 0, at: start - day, parents: [], value: makeRule('0025') },
    { kind: 'prescription', id: 'replacement', epoch: 0, at: start + 8 * day, parents: ['original'], value: makeRule('0289') },
    { kind: 'goals', id: 'first-goal', epoch: 0, at: start - day, parents: [],
      value: [{ exerciseIds: ['0025'], windowDays: 7, minimum: 1, ideal: 2, priority: 1 }] },
    { kind: 'goals', id: 'next-goal', epoch: 0, at: start + 8 * day, parents: ['first-goal'],
      value: [{ exerciseIds: ['0289'], windowDays: 7, minimum: 2, ideal: 3, priority: 1 }] },
  ];
  assert.equal((await h.call('PUT', '/api/data', { headers: owner, body: { state: initial, baseRev: initial._rev } })).status, 200);
  const token = async scopes => bearer((await h.call('POST', '/api/tokens', { headers: owner, body: { name: 'Synthetic HQ', scopes } })).body.token);
  const read = await token({ fitness: 'view' });
  const write = await token({ fitness: 'apply' });
  const correct = await token({ fitness: 'apply', fitnessHistory: 'apply' });
  const post = (headers, body) => h.call('POST', '/api/token/personal-hq', { headers, body });
  const snapshot = (await post(read, { action: 'history', from, to })).body;
  assert.equal(snapshot.schedule.length, 7);
  assert.ok(snapshot.schedule.every(slot => slot.exerciseId === '0025' && slot.prescriptionId === 'original'));
  const mixed = await token({ fitness: 'apply', workouts: 'apply', plans: 'apply' });
  const mixedScopes = (await h.call('GET', '/api/token/me', { headers: mixed })).body.token.scopes;
  assert.equal(mixedScopes.workouts, 'view');
  assert.equal(mixedScopes.plans, 'view');
  assert.equal((await h.call('PUT', '/api/token/data', { headers: mixed, body: {
    baseRev: snapshot.revision, baseWid: snapshot.wid, state: { workouts: [] },
  } })).status, 403);
  const { revision, wid } = snapshot;
  const batch = { action: 'history-batch', revision, wid, requestId: 'synthetic-week', operations: [
    { kind: 'rehab', from, to, status: 'complete', exceptions: [
      { exerciseId: '0025', opensAt: start + day, status: 'partial' },
      { exerciseId: '0025', opensAt: start + 2 * day, status: 'missed' },
    ] },
    { kind: 'activity-range', from, to, sport: 'other', count: 2 },
    { kind: 'workout', d: '2026-11-06', entries: [{ id: '0025', sets: [{ jumpHeightCm: 28, rangeOfMotionDeg: 81 }] }] },
    { kind: 'workout', d: '2026-11-07', entries: [{ id: '0025', sets: [{ r: 6 }] }] },
    { kind: 'activity', activity: { d: '2026-11-05', sport: 'ride', min: 30 } },
    { kind: 'activity', activity: { d: '2026-11-05', sport: 'ride', min: 40 } },
  ] };
  assert.equal((await post(read, batch)).status, 403);
  assert.equal((await post(write, { ...batch, operations: [...batch.operations, { kind: 'delete' }] })).status, 400);
  const saved = await post(write, batch);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await post(write, batch)).body.replayed, true);
  const history = (await post(read, { action: 'history', from, to })).body;
  assert.equal(history.rehabReports.length, 7);
  assert.equal(history.rehabReports.filter(report => report.status === 'complete').length, 5);
  assert.equal(history.activityRanges[0].count, 2);
  assert.equal(history.activities.length, 2);
  const reported = history.workouts.find(workout => workout.reported);
  assert.ok(reported);
  assert.equal(reported.start, undefined);
  assert.equal(reported.end, undefined);
  assert.deepEqual(reported.entries[0].sets[0], { jumpHeightCm: 28, rangeOfMotionDeg: 81, done: true });
  assert.ok(history.rehabReports.every(report => !Object.hasOwn(report, 'reps')));
  const correction = { action: 'history-batch', revision: saved.body.revision, wid: saved.body.wid,
    requestId: 'fix-durations', operations: [{ kind: 'correct-activity', id: history.activities[0].id, changes: { min: 35 } },
      { kind: 'correct-workout', id: reported.id, entry: 0, row: 0, changes: { rangeOfMotionDeg: 85 } }] };
  assert.equal((await post(write, correction)).status, 403);
  assert.equal((await post(correct, { ...correction, revision })).body.code, 'stale-revision');
  const repWorkout = history.workouts.find(workout => workout.reported && workout.d === to);
  const correctReps = { kind: 'correct-workout', id: repWorkout.id, entry: 0, row: 0 };
  assert.equal((await post(correct, { ...correction, operations: [
    correction.operations[0], { ...correctReps, changes: { sec: 20 } },
  ] })).status, 400);
  const afterRejection = (await post(read, { action: 'history', from, to })).body;
  assert.equal(afterRejection.revision, saved.body.revision);
  assert.deepEqual(afterRejection.activities, history.activities);
  assert.deepEqual(afterRejection.workouts, history.workouts);
  correction.operations.push({ ...correctReps, changes: { r: 8 } });
  correction.operations.push({ kind: 'correct-workout', id: 'side-observation', entry: 0, row: 0, side: 'L',
    changes: { rangeOfMotionDeg: 95, movementQuality: null } });
  assert.equal((await post(correct, correction)).status, 200);
  const revised = (await post(read, { action: 'history', from, to })).body;
  assert.equal(revised.activities.find(activity => activity.id === history.activities[0].id).min, 35);
  assert.equal(revised.workouts.length, history.workouts.length);
  assert.equal(revised.workouts.find(workout => workout.id === reported.id).entries[0].sets[0].rangeOfMotionDeg, 85);
  assert.deepEqual(revised.workouts.find(workout => workout.id === repWorkout.id).entries[0].sets[0], { r: 8, done: true });
  const sides = revised.workouts.find(workout => workout.id === 'side-observation').entries[0].sets[0].sides;
  assert.deepEqual(sides.L, { w: 10, r: 5, done: true, rangeOfMotionDeg: 95 });
  assert.deepEqual(sides.R, { w: 10, r: 5, done: true, rangeOfMotionDeg: 90 });

  assert.deepEqual(revised.workouts.find(workout => workout.id === reported.id).corrections[0].before, { rangeOfMotionDeg: 81 });
  assert.deepEqual(revised.activities.find(activity => activity.id === history.activities[0].id).corrections[0].before, { min: history.activities[0].min });
  const invalidation = { action: 'history-batch', revision: revised.revision, wid: revised.wid,
    requestId: 'invalidate-synthetic', operations: [
      { kind: 'classify-evidence', record: 'workout', id: reported.id, classification: 'test', reason: 'Synthetic trial' },
      { kind: 'classify-evidence', record: 'activity', id: history.activities[0].id, classification: 'invalid', reason: 'Erroneous duration' },
    ] };
  assert.equal((await post(write, invalidation)).status, 403);
  assert.equal((await post(correct, invalidation)).status, 200);
  assert.equal((await post(correct, invalidation)).body.replayed, true);
  const classified = (await post(read, { action: 'history', from, to })).body;
  assert.equal(classified.workouts.find(w => w.id === reported.id).evidence.classification, 'test');
  assert.equal(classified.activities.find(a => a.id === history.activities[0].id).evidence.classification, 'invalid');
  assert.deepEqual(classified.workouts.find(w => w.id === repWorkout.id), revised.workouts.find(w => w.id === repWorkout.id));
  assert.equal((await post(correct, { ...invalidation, requestId: 'stale-classification' })).body.code, 'stale-revision');

  const oldClient = (await h.call('GET', '/api/data', { headers: owner })).body.state;
  const staleWorkout = oldClient.workouts.find(w => w.id === reported.id);
  delete staleWorkout.evidence;
  delete staleWorkout.corrections;
  staleWorkout.entries[0].sets[0].rangeOfMotionDeg = 81;
  staleWorkout.note = 'Later device note';
  const staleActivity = oldClient.activities[history.activities[0].id];
  delete staleActivity.evidence;
  delete staleActivity.corrections;
  staleActivity.min = history.activities[0].min;
  staleActivity.note = 'Later device activity note';
  assert.equal((await h.call('PUT', '/api/data', { headers: owner, body: { state: oldClient, baseRev: oldClient._rev } })).status, 200);
  const retained = (await post(read, { action: 'history', from, to })).body;
  assert.equal(retained.workouts.find(w => w.id === reported.id).evidence.classification, 'test');
  assert.equal(retained.activities.find(a => a.id === history.activities[0].id).evidence.classification, 'invalid');
  assert.equal(retained.workouts.find(w => w.id === reported.id).entries[0].sets[0].rangeOfMotionDeg, 85);
  assert.equal(retained.workouts.find(w => w.id === reported.id).note, 'Later device note');
  assert.equal(retained.activities.find(a => a.id === history.activities[0].id).min, 35);
  assert.equal(retained.activities.find(a => a.id === history.activities[0].id).note, 'Later device activity note');

  const secondWeek = { from: '2026-11-09', to: '2026-11-15' };
  const later = (await post(read, { action: 'history', ...secondWeek })).body;
  assert.equal(later.schedule.length, 7);
  assert.ok(later.schedule.every(slot => slot.exerciseId === '0289' && slot.prescriptionId === 'replacement'));
  assert.equal(later.versions[0].goals[0].minimum, 2);
  assert.equal(revised.versions[0].goals[0].minimum, 1);
  const retry = { action: 'history-batch', revision: later.revision, wid: later.wid, requestId: 'next-synthetic-week',
    operations: [{ kind: 'rehab', ...secondWeek, status: 'missed', exceptions: [
      { exerciseId: '0289', opensAt: start + 8 * day, status: 'complete' },
    ] }] };
  const attempts = await Promise.all([post(write, retry), post(write, retry)]);
  assert.deepEqual(attempts.map(result => result.status), [200, 200]);
  assert.deepEqual(attempts.map(result => result.body.replayed).sort(), [false, true]);
  const postRetry = (await post(read, { action: 'history', ...secondWeek })).body;
  assert.equal(postRetry.rehabReports.filter(report => report.status === 'missed').length, 6);
  assert.ok(postRetry.rehabReports.every(report => report.prescriptionId === 'replacement'));
});
