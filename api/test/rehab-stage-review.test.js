import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewRehabStage } from '../coach/core/rehab-stage-review.js';

const config = {
  stages: [{ dailyId: 'daily-1' }, { dailyId: 'daily-2', alternateId: 'strength-2' }],
  stage: 1, startsOn: '2026-01-01', cyclingStartsOn: '2026-01-02',
  day: '2026-01-08', now: Date.parse('2026-01-08T12:00Z'),
};
const routines = ['daily-1', 'daily-2', 'strength-2'].map(id => ({ id, prog: 'off', ex: [{ id: 'exercise', sets: 1 }] }));
const workout = (d, routineId, id = d + routineId) => ({
  id, d, routineId, start: Date.parse(d + 'T10:00Z'), end: Date.parse(d + 'T10:10Z'),
  entries: [{ id: 'exercise', sets: [{ done: true, r: 10 }] }],
});
const workouts = Array.from({length: 7}, (_, i) => workout('2026-01-0' + (i + 1), 'daily-1'));
const state = { routines, workouts };
const review = { day: '2026-01-08', tolerated: true, dosesConfirmed: true };
const recovery = { observation: { pain: 1, swelling: 'same' }, at: Date.parse('2026-01-08T10:00Z') };

test('level one remains daily and cycling alternates across the week boundary', () => {
  const result = reviewRehabStage(state, { ...config, day: '2026-01-07' });
  assert.deepEqual(result.days.slice(0, 4), [
    { date: '2026-01-07', routineIds: ['daily-1'], cycling: false },
    { date: '2026-01-08', routineIds: ['daily-1'], cycling: true },
    { date: '2026-01-09', routineIds: ['daily-1'], cycling: false },
    { date: '2026-01-10', routineIds: ['daily-1'], cycling: true },
  ]);
});

test('later stage alternates strengthening independently of cycling', () => {
  const result = reviewRehabStage(state, {...config, stage: 2, startsOn: '2026-01-07',
    alternateStartsOn: '2026-01-07', day: '2026-01-07'});
  assert.deepEqual(result.days.slice(0, 3), [
    { date: '2026-01-07', routineIds: ['daily-2', 'strength-2'], cycling: false },
    { date: '2026-01-08', routineIds: ['daily-2'], cycling: true },
    { date: '2026-01-09', routineIds: ['daily-2', 'strength-2'], cycling: false },
  ]);
});

test('an explicitly excluded test session cannot fulfil a day', () => {
  const result = reviewRehabStage(state, {...config, review, excludedWorkoutIds: [workouts[0].id]}, { recovery });
  assert.equal(result.status, 'hold');
  assert.deepEqual(result.missing, ['2026-01-01']);
  assert.equal(state.workouts.length, 7);
});

test('a full week of training ticks without recovery and tolerance evidence never advances', () => {
  const result = reviewRehabStage(state, config);
  assert.equal(result.status, 'hold');
  assert.ok(result.blockers.includes('tolerance-not-confirmed'));
  assert.ok(result.blockers.includes('recovery-needs-review'));
});

test('a tolerated and documented week is ready for review but never auto-applies', () => {
  const result = reviewRehabStage(state, {...config, review}, { recovery });
  assert.equal(result.status, 'ready-for-stage-review');
  assert.equal(result.nextStage, 2);
  assert.equal(result.medicalClearance, false);
  assert.equal(result.applied, false);
});

test('increased swelling or an existing coach hold blocks review readiness', () => {
  const result = reviewRehabStage(state, {...config, review}, {
    recovery: {...recovery, observation: {...recovery.observation, swelling: 'more'}},
    holdProgressionForActivity: true,
  });
  assert.deepEqual(result.blockers, ['recovery-needs-review', 'existing-coach-hold']);
});

test('cannot choose an unconfirmed strength-block anchor or an automatically progressing routine', () => {
  assert.throws(() => reviewRehabStage(state, {...config, stage: 2}), /start date/);
  assert.throws(() => reviewRehabStage({...state, routines: [{...routines[0], prog: 'linear'}, ...routines.slice(1)]}, config), /progression off/);
});

test('later stage requires both scheduled blocks, not just its daily work', () => {
  const later = Array.from({length: 7}, (_, i) => workout('2026-01-0' + (i+1), 'daily-2'));
  const result = reviewRehabStage({...state, workouts: later}, {...config, stage: 2,
    alternateStartsOn: '2026-01-01', review}, {recovery});
  assert.deepEqual(result.missing, ['2026-01-01', '2026-01-03', '2026-01-05', '2026-01-07']);
});

test('invalidated work remains visible in history but cannot fulfil a day', () => {
  const invalid = { ...workouts[0], evidence: { classification: 'test', reason: 'synthetic record', at: config.now } };
  const history = [invalid, ...workouts.slice(1)];
  const result = reviewRehabStage({ ...state, workouts: history }, { ...config, review }, { recovery });
  assert.deepEqual(result.missing, ['2026-01-01']);
  assert.equal(history.length, 7);
});

test('warmups and completed checkmarks without an actual dose cannot fulfil a day', () => {
  const history = workouts.map((w, i) => i < 2 ? { ...w, entries: [{ id: 'exercise', sets: [{ done: true, ...(i === 0 ? { r: 10, phase: ' Warm-Up ' } : {}) }] }] } : w);
  const result = reviewRehabStage({ ...state, workouts: history }, { ...config, review }, { recovery });
  assert.deepEqual(result.missing, ['2026-01-01', '2026-01-02']);
});
