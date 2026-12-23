import { todaySnapshot } from '../../frontend/src/lib/fitness-coach/today.js'
import { reviewProgramme } from '../../frontend/src/lib/fitness-coach/programme-review.js'
import { eligibleEvidence } from '../../api/coach/core/evidence.js'
import { createExerciseTool, createRoutineTool, updateRoutineTool } from './routine-tools.js'
import { reviewRehabStage } from '../../api/coach/core/rehab-stage-review.js'
import { canonical } from '../../api/coach/core/fitness-events.js'
import { z } from 'zod'
import { apiConfig, apiFetch } from './api-client.js'
import { withCustomsIndexed, isoDate } from './tools.js'
import { ACTIVITY_EFFORTS, SPORTS } from '../../frontend/src/lib/activities.js'
import { exOr } from '../../frontend/src/lib/exercises.ts'
import { profileUnit } from '../../frontend/src/lib/ex-unit.js'
import { activityContext } from '../../frontend/src/lib/fitness-coach/activity.ts'
import { goalProgress, planFromProfile, currentLimits } from '../../frontend/src/lib/fitness-coach/plan.js'

const path = '/api/token/personal-hq'
const revision = z.number().int().nonnegative().describe('Profile revision supplied by fitness_summary or the most recent write receipt.')
const wid = z.string().max(128).nullable().describe('Write ID supplied with that revision. Pass null when the profile has no write ID.')
const requestId = z.string().regex(/^[\w-]{1,80}$/).describe('Stable ID for this report. Reuse it and the identical report on retry.')
const timestamp = z.number().int().positive().describe('Unix epoch milliseconds.')
const capability = z.string().min(1).max(4096)
const read = { fitness: 'view' }
const log = { fitness: 'apply' }
const edits = { fitness: 'view', fitnessEdits: 'apply' }
const program = { fitness: 'view', fitnessProgram: 'apply' }

const dateRange = {
  from: isoDate(), to: isoDate(),
  utcOffsetMinutes: z.number().int().min(-720).max(840).optional().describe('Local UTC offset for the period. Split ranges at timezone changes.'),
}
const activity = z.strictObject({
  d: isoDate(), sport: z.enum(SPORTS), min: z.number().int().min(1).max(1440).nullable().optional(),
  at: timestamp.optional().describe('Actual start time, if known.'),
  effort: z.enum(ACTIVITY_EFFORTS).optional(), note: z.string().max(2000).optional(), km: z.number().min(0.01).max(999.99).optional(),
})
const status = z.enum(['complete', 'partial', 'missed'])
const recordId = z.string().min(1).max(128)
const actualRow = z.strictObject({
  r: z.number().int().positive().optional(), w: z.number().nonnegative().optional(),
  sec: z.number().positive().optional(), m: z.number().positive().optional(),
  min: z.number().positive().optional(), speed: z.number().nonnegative().optional(), km: z.number().positive().optional(),
  jumpHeightCm: z.number().min(0).max(300).optional(), rangeOfMotionDeg: z.number().min(0).max(360).optional(), movementQuality: z.string().min(1).max(500).optional(),
})
const correctionRow = actualRow.extend({ jumpHeightCm: z.number().min(0).max(300).nullable().optional(),
  rangeOfMotionDeg: z.number().min(0).max(360).nullable().optional(), movementQuality: z.string().min(1).max(500).nullable().optional() })
const occurrence = z.strictObject({ id: z.string().max(500), revisionId: recordId, activationId: recordId, blockId: recordId, day: isoDate() })
const operations = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('activity'), activity }),
  z.strictObject({ kind: z.literal('tolerance'), revisionId: recordId, sport: z.enum(['walking', 'cycling']), from: isoDate(), to: isoDate(), tolerated: z.boolean().nullable() }),
  z.strictObject({ kind: z.literal('calendar-rehab'), occurrence, status }),
  z.strictObject({ kind: z.literal('calendar-attribution'), occurrence, record: z.enum(['workout', 'activity']), recordId, exerciseId: recordId.optional() }),
  z.strictObject({ kind: z.literal('activity-range'), from: isoDate().optional(), to: isoDate().optional(), utcOffsetMinutes: dateRange.utcOffsetMinutes,
    sport: z.enum(SPORTS), count: z.number().int().min(1).max(50), note: z.string().max(2000).optional() }),
  z.strictObject({
    kind: z.literal('rehab'), ...dateRange, status,
    exceptions: z.array(z.strictObject({ exerciseId: recordId, opensAt: timestamp, status })).max(500).optional(),
  }),
  z.strictObject({
    kind: z.literal('workout'), d: isoDate(), start: timestamp.optional(), end: timestamp.optional(),
    name: z.string().max(80).optional(), unit: z.enum(['kg', 'lb']).optional(),
    entries: z.array(z.strictObject({ id: recordId, sets: z.array(actualRow).min(1).max(40) })).min(1).max(30),
  }),
  z.strictObject({
    kind: z.literal('correct-workout'), id: recordId, entry: z.number().int().nonnegative(),
    row: z.number().int().nonnegative(), side: z.enum(['L', 'R']).optional(), changes: correctionRow,
  }),
  z.strictObject({ kind: z.literal('classify-evidence'), record: z.enum(['workout', 'activity']), id: recordId, classification: z.enum(['test', 'invalid']), reason: z.string().min(1).max(500) }),
  z.strictObject({ kind: z.literal('link-activity'), id: recordId, importedId: recordId }),
  z.strictObject({ kind: z.literal('distinct-activity'), id: recordId, importedId: recordId }),
  z.strictObject({
    kind: z.literal('correct-activity'), id: recordId,
    changes: z.strictObject({
      min: z.number().int().min(1).max(1440).nullable().optional(), km: z.number().min(0.01).max(999.99).optional(),
      effort: z.enum(ACTIVITY_EFFORTS).optional(), note: z.string().max(2000).optional(),
    }),
  }),
])

async function request(action, params) {
  const opts = { returnStatuses: [400, 403] }
  const result = await apiFetch(apiConfig(), path, action ? { ...opts, method: 'POST', body: { action, ...params } } : opts)
  if (result.status !== 200) return { error: true, data: result.body || { code: 'api-error', error: 'CalebsGym rejected the request.' } }
  return { data: result.body }
}

async function fromSnapshot(calculate) {
  const response = await request()
  if (response.error) return response
  const { state, serverTime, ...snapshot } = response.data
  return { data: { ...snapshot, serverTime, ...withCustomsIndexed(state, () => calculate(state, serverTime)) } }
}

function write(name, action, needs, description, schema, idempotent) {
  return {
    name, description, needs, schema: z.strictObject(schema),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: idempotent, openWorldHint: false },
    handler: async params => {
      const result = await request(action, params)
      if (result.error || !action.startsWith('save-')) return result
      const snapshot = await request()
      if (snapshot.error) return snapshot
      const { state } = snapshot.data
      const receipt = result.data
      const saved = action === 'save-goal'
        ? [...(currentLimits(state, snapshot.data.serverTime).goals || []), ...(currentLimits(state, snapshot.data.serverTime).personalGoals || [])][receipt.index]
        : (action === 'save-routine' ? state.routines : state.customEx)?.find(item => item.id === receipt.record.id)
      const verified = !!saved && Object.entries(receipt.record).every(([key, value]) => JSON.stringify(canonical(saved[key])) === JSON.stringify(canonical(value)))
      return { data: { ...receipt, verified, readback: saved ?? null } }
    },
  }
}

const { dry_run: _exerciseDry, ...exerciseInput } = createExerciseTool.schema
const { dry_run: _routineDry, weekdays: _weekdays, ...routineInput } = createRoutineTool.schema
const { dry_run: _updateDry, weekdays: _updateDays, expected_revision: _expected, routine_id: _routineId, ...routinePatch } = updateRoutineTool.schema
const goalInput = z.strictObject({
  label: z.string().min(1).max(500).optional(), metric: z.string().optional(),
  exerciseIds: z.array(recordId).optional(), muscles: z.array(z.string()).optional(),
  windowDays: z.number().positive().optional(), priority: z.number().positive().optional(),
  minimum: z.number().nonnegative().optional(), ideal: z.number().positive().optional(),
  assessments: z.array(z.strictObject({ text: z.string().min(1).max(500), certainty: z.enum(['reported', 'uncertain']), date: isoDate().optional(), from: isoDate().optional(), to: isoDate().optional() })).max(50).optional(),
  stimulus: z.string().optional(), qualifyingMetric: z.string().optional(), qualifyingDose: z.number().positive().optional(),
  activity: z.strictObject({ sports: z.array(z.enum(SPORTS)).min(1), minMinutes: z.number().positive().optional(), minEffort: z.enum(ACTIVITY_EFFORTS).optional() }).optional(),
})
export const PERSONAL_HQ_TOOLS = [
  write('save_personal_goal', 'save-goal', edits, 'Save only when the user explicitly requests creation or editing of a personal goal. Read fitness_summary first. Pass index to edit; omit to create. Qualitative goals allow approved exercise and activity opportunities, priority and factual assessments with explicit certainty and optional dates. Never invent numeric targets or dates.', { revision, wid, requestId, index: z.number().int().nonnegative().optional(), goal: goalInput }, true),
  write('save_custom_exercise', 'save-exercise', edits, 'Save a custom exercise only on explicit request. Search existing exercises first and clarify conflicts. Use a stable request ID.', { revision, wid, requestId, exercise: z.strictObject(exerciseInput) }, true),
  write('save_personal_routine', 'save-routine', edits, 'Save a personal routine only on explicit request. Read existing routines and restrictions first. Pass routineId when editing; omit when creating. Resolve ambiguous exercise names and clinical conflicts before retrying.', { revision, wid, requestId, routineId: recordId.optional(), routine: z.union([z.strictObject(routineInput), z.strictObject(routinePatch)]) }, true),
  {
    name: 'personal_edit_records', description: 'Read synced routines and custom exercises with revision for explicit personal edits.',
    needs: edits, schema: z.strictObject({}),
    handler: () => fromSnapshot(state => ({ routines: state.routines || [], customExercises: state.customEx || [] })),
  },
  {
    name: 'fitness_summary',
    description: 'Get the last synced fitness snapshot, including rolling goal progress, recent training and activity, recovery observations, clinician restrictions and revision. Devices may have newer unsynced data.',
    needs: read, schema: z.strictObject({ day: isoDate().optional(), minutes: z.number().int().min(1).max(180).optional(), unavailable: z.array(z.string().min(1).max(100)).max(100).optional() }),
    handler: params => fromSnapshot((state, now) => {
      const { goals, personalGoals, recovery, conflicts, prescription, prescriptionRevisions, exercises, programme } = currentLimits(state, now)
      const context = activityContext(state, now)
      const weekAgo = now - 7 * 86400000
      const completed = (state.workouts || []).filter(eligibleEvidence).filter(w => w.reported && w.start == null
        ? w.d >= new Date(weekAgo).toISOString().slice(0, 10)
        : w.start >= weekAgo && w.end >= w.start && w.end <= now)
      return {
        today: todaySnapshot(state, { now, day: params.day ?? programme?.day ?? new Date(now).toISOString().slice(0, 10), minutes: params.minutes ?? 30, unavailable: params.unavailable }),
        freshness: { source: 'server-snapshot', deviceEvidence: 'unknown', syncedAt: state._ts || null },
        goals: goalProgress(state, [...(goals || []), ...(personalGoals || [])], prescription, now),
        recovery: { ...recovery, holdProgressionForActivity: context.holdProgression },
        conflicts,
        ...(programme ? { programme, programmeReview: reviewProgramme(state, now) } : {}),
        restrictions: {
          validUntil: prescription?.validUntil ?? null, openEnded: prescription?.validUntil === null && prescription.openEnded === true, exercises: prescription?.exercises ?? {},
          eligibleExerciseIds: Object.keys(exercises), prescriptionRevisions,
        },
        recentTraining: {
          completedWorkouts: completed.length,
          latest: completed.slice().sort((a, b) => b.end - a.end).slice(0, 10).map(({ id, d, start, end }) => ({ id, d, start, end })),
          activities: context.completed.filter(({ end }) => end >= weekAgo).sort((a, b) => b.end - a.end).slice(0, 20)
            .map(({ activity: { id, d, sport, min, effort, src, capturedVia }, end }) => ({ id, d, sport, min, effort, src, capturedVia, end })),
        },
        limitations: ['Snapshot includes only synced data. Device-local edits and workouts in progress may be newer.'],
      }
    }),
  },
  {
    name: 'review_rehab_stage',
    description: 'Preview the next fourteen dated rehabilitation days for an explicitly selected stage, with independent alternate-day cycling and strengthening anchors. Review the previous seven days of actual sessions, recovery and explicitly reported tolerance. Exclude known test IDs. Never infer clearance, change stage, write a plan or prescribe exercise doses. Ask for missing anchors or confirmation; do not fabricate them.',
    needs: read,
    schema: z.union([z.strictObject({}), z.strictObject({
      stages: z.array(z.strictObject({ dailyId: recordId, alternateId: recordId.optional() })).min(1).max(16),
      stage: z.number().int().min(1).max(16),
      startsOn: isoDate(), cyclingStartsOn: isoDate(), alternateStartsOn: isoDate().optional(),
      day: isoDate().describe('Current local calendar date.'),
      excludedWorkoutIds: z.array(recordId).max(100).optional(),
      review: z.strictObject({
        day: isoDate(),
        tolerated: z.boolean().describe('Only true on explicit report that the preceding normal week was tolerated.'),
        dosesConfirmed: z.boolean().describe('Only true when the doses and variants required for progression have actually been confirmed.'),
      }).optional(),
    })]),
    handler: params => fromSnapshot((state, now) => {
      const persisted = reviewProgramme(state, now)
      if (persisted) return persisted
      if (!params.stages) return { status: 'hold', blockers: ['no-programme'], medicalClearance: false, applied: false }
      const { recovery, conflicts, prescription } = currentLimits(state, now)
      const context = activityContext(state, now)
      return reviewRehabStage(state, { ...params, now }, {
        recovery, conflicts, holdProgressionForActivity: context.holdProgression, clinicalHold: !!prescription,
      })
    }),
  },
  {
    name: 'recommend_workout',
    description: 'Run the deterministic CalebsGym planner on the synced snapshot for the user’s local date and available training minutes. Returns planned rows, goal coverage, restrictions and reasons. This tool does not start or log a workout.',
    needs: read,
    schema: z.strictObject({
      day: isoDate().describe('Current local date YYYY-MM-DD in the user’s time zone.'),
      minutes: z.number().int().min(1).max(1440).describe('Available minutes after accounting for the user’s scheduling constraints.'),
      unavailable: z.array(z.string().min(1).max(100)).max(100).optional().describe('Equipment unavailable for this session, using catalogue or custom kit names.'),
    }),
    handler: params => fromSnapshot((state, now) => {
      const workout = planFromProfile(state, { ...params, now })
      const { goals, personalGoals, prescription } = currentLimits(state, now)
      return {
        unit: profileUnit(state),
        workout: { ...workout, entries: workout.entries.map(entry => ({ ...entry, name: exOr(entry.id).n })) },
        goals: goalProgress(state, [...(goals || []), ...(personalGoals || [])], prescription, now),
        rationale: workout.reason || ((workout.rehab?.some(dose => dose.planned) || workout.programme?.occurrences.some(dose => dose.planned)) ? 'due-prescribed-work' : 'outstanding-goal-coverage'),
        availableMinutes: params.minutes,
      }
    }),
  },
  {
    name: 'fitness_history',
    description: 'Look up native records, possible activity matches, historical goal and prescription versions and dated rehabilitation windows and calendar occurrences. Read this before retrospective logging.',
    needs: read, schema: z.strictObject(dateRange),
    handler: params => request('history', params),
  },
  write('log_fitness_history', 'history-batch', log,
    'Atomically record dated fitness actuals, date ranges or entirely unknown dates for activity, or reported rehabilitation completion. Calendar reports cite a listed occurrence; verified calendar attribution, corrections, test/invalid evidence classification and same/distinct activity decisions require the fitness history correction grant. Use fresh fitness_history revision and a stable requestId.',
    { revision, wid, requestId, operations: z.array(operations).min(1).max(50) }, true),
  write('log_activity', 'activity', log, 'Record completed sport or incidental activity. Omit unknown duration or effort.',
    { revision, wid, requestId, activity }, true),
  write('log_recovery', 'recovery', log, 'Record a user-reported recovery observation. Preserve unknown pain and swelling. This is a check-in, not medical clearance.', {
    revision, wid, requestId,
    observation: z.strictObject({
      at: timestamp, pain: z.number().int().min(0).max(10).nullable(),
      swelling: z.enum(['less', 'same', 'more', 'unknown']).describe('Compared with the user’s baseline.'),
    }),
  }, true),
  write('propose_goal_change', 'propose', program, 'Validate one existing goal’s priority or target change. Show the exact result and direct the user to signed-in CalebsGym for approval. Clinical prescriptions and scheduled rehabilitation goals are protected.', {
    revision, wid,
    change: z.strictObject({
      index: z.number().int().nonnegative().describe('Zero-based index from fitness_summary.'),
      priority: z.number().positive().max(1000).optional(), minimum: z.number().min(0).max(1e9).optional(),
      ideal: z.number().positive().max(1e9).optional(),
    }),
  }, false),
  write('propose_stage_transition', 'propose', program, 'Propose the exact reviewed rehabilitation stage transition for signed owner approval. Does not create a prescription.', {
    revision, wid, change: z.strictObject({ kind: z.literal('stage-transition'), revisionId: recordId, nextStage: recordId }),
  }, false),
  write('apply_stage_transition', 'apply', program, 'Apply the exact signed stage transition approval after verifying current evidence.', {
    revision, approval: capability,
  }, true),
  write('apply_goal_change', 'apply', program, 'Apply an exact, unexpired goal change using the approval receipt issued in signed-in CalebsGym. Keep the original revision. If it is stale, propose and obtain fresh approval.', {
    revision, approval: capability.describe('Opaque approval receipt from the CalebsGym owner review page.'),
  }, true),
]

