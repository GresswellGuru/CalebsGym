# Development handoff

The [original v1.0](specification.md) is stored unchanged. See the [traceability](reuse-and-gaps.md), [source audit](upstream-audit.md), [architecture](architecture.md), [implementation plan](implementation-plan.md), and [setup](tooling.md).

The first slice launched and logged a validated synthetic workout. The second slice stores goal minimums and ideals, exercise approvals, and recovery check-ins in the native profile. The coached launch reads only persisted inputs. The real store and simulated Capacitor filesystem restore both coaching data and a completed workout while networking is disabled. Authenticated API tests verify stale revision rejection and event retention across retry and legacy omission.

Use normal profile updates to append events. Competing clinical revisions block coached launch until their heads are explicitly reviewed. An uncertain symptom rule leaves its affected exercise out, while configured reductions rebuild with progression off and check all realized rows. The first two slices use straight rep prescriptions and session-count goals. The third slice brings check-in, time presets and custom duration, preview and guarded native launch to Home. It remembers only the duration preference on the device. The fresh-check-in path is three button taps from Home using remembered time, or four with a different preset. A new check-in adds two field selections. New coaching copy is currently English. The multidisciplinary slice extends the same native launch and adaptation paths to exercise-specific metrics.

The pinned upstream baseline had two reproducible StreakCalendar failures at a month boundary. Calendar code remains outside these changes. See the first-slice commit and onboarding history for full baseline checks.

## Device and deployment acceptance

Deferred until the physical Android phone and private laptop are available.

- [ ] Start the upstream laptop deployment with a persistent data directory, verify private access, pair the phone and validate authentication.
- [ ] Record a stock workout in airplane mode, force-stop and reopen the app, then check set flags, history and the workout ID.
- [ ] Repeat with synthetic coaching data from the adaptive Home entry. Check recovery freshness and exclusion/reduction behavior after restart.
- [ ] Put the laptop to sleep, record offline, then wake and reconnect. Check pending sync, retries and duplicate prevention across both devices.
- [ ] Edit synthetic approvals concurrently on two devices and verify the visible review path and safe resolution once the editing UI is available.
- [ ] Export, restore and roll back a private backup with coaching metadata. Check stale backup and profile reset behavior on device.
- [ ] Verify Health Connect permissions, activity readback and deduplication for the required sports.
- [ ] Verify 15/30/45/60-minute launches, native workout interactions, touch accessibility, dark mode and under-one-minute daily overhead.

## Mid-session adaptation

From the native workout menu, choose **Adapt remaining workout**, enter the minutes left and optionally skip an exercise, mark equipment unavailable or make a recovery check-in. Review the remaining sets and apply. Zero minutes leaves only logged work. Exercise skips and equipment exclusions belong to the active workout. Equipment availability can be edited again in the same sheet.

The local planner credits work already recorded in this session, ranks outstanding goals, and uses the native progression, equipment and warmup builders. Every proposed row is checked against the current approval and symptom response. The optional minWorkRows field sets a minimum for that exercise's work sets in the session. Completed rows share its maxRows cap, which includes warmups. Explicit minimum doses already planned in the session can remain eligible after goal credit, and the review flags a missed dose. Rebuilt partial prescriptions stay out of progression. A stale review applies neither the prescription nor its check-in. The native workout keeps its ID, clock, logged rows and rest countdown. Finishing still uses native history.

### Time utilisation

The synthetic 15-, 30-, 45- and 60-minute cases with one uncovered goal and one approved exercise produce the same bounded three-set prescription. A shortened session can remove whole exercises or trim working sets, preserving warmups and any configured minimum that fits. Longer budgets can restore a trimmed dose up to its normal prescription, or make meaningful approved exercises feasible. Extra time stays unallocated when further work would earn no session credit or the approved pool, equipment, fatigue, row caps and minimum doses constrain selection. The estimate includes setup, native rest and warmups. Compare estimates to measured durations once device validation resumes.

## Prescribed rehabilitation timing and dependencies

The optionally scheduled exercise fields are part of the existing versioned prescription event. Use the existing clinical review path to publish or revise them. Home and the native adaptation sheet can review the plan and record symptoms. They expose no prescription editor or automatic rescheduling action.

For synthetic configuration, add `minWorkRows` to a straight-rep exercise's existing bounds and add `rehab: { startsAt, intervalHours, windowHours, recoveryHours, reps }`. `startsAt` is a Unix timestamp in milliseconds. A dose recurs once per elapsed interval. Its window opens at the start of the interval and closes after `windowHours`. Windows must be positive and cannot overlap. Omit `recoveryHours` to apply no additional interval beyond native recovery checks. Omit `reps` to keep the native rep target and qualify a bounded working set with at least one rep. When supplied, `reps` supplies the planned target and the minimum reps for credit. The planner proposes exactly the configured number of work sets for a fresh dose and the still-feasible remainder of a partial dose in the same workout. A start time at the intended local hour anchors the elapsed schedule. Travel and daylight saving do not shift it.

On an approved exercise, `after: [exerciseId]` requires that exercise first in the same workout. Define prerequisite groups in `prescription.blocks` as named entries with `exercises: [exerciseId]`. An exercise can reference a block with `afterBlocks: [blockName]`. A block can reference other blocks with its optional `after: [blockName]` field, which applies the prerequisite to each exercise in the dependent block. Each prerequisite needs its configured working-set minimum, or at least one qualifying work set when omitted, with its proposed work finished before the dependent starts. Missing references and cycles pause coached proposals for review. The native builder still applies equipment, fatigue, time and workload limits.

Due scheduled exercises and their explicitly required prerequisites rank before goal work. A dose is complete only after the recorded working sets meet the prescription in a single workout. The review shows completion, partial work, missed windows and deferred work from the current open window and most recent closed window. A finished partial attempt uses that window's opportunity. The planner never transfers missed sets to another window or offers a second dose in the same window. Review a missed or infeasible dose with the clinician before rescheduling. The app preserves logged sets and will apply timing changes only from a revised prescription. Progress is derived from native timestamped workouts using the current prescription. The first logged working set assigns an exercise attempt to a window. Older records use the workout start when set timestamps are unavailable. This is an elapsed-time schedule and a local review, with no calendar integration, long-term dose ledger or confirmation that a clinician has been contacted.

The next slice is activity qualification and provenance. Exercise Health Connect readback and deduplication when the Android device is available. Start with synthetic coverage for manual activities and for the distinction between workload and qualifying goal credit. Use the goal and prescription fields below to configure native exercise tracking.

Persistence slice verification on Node 26 passed 398 focused frontend tests, 29 focused API tests, the frontend type check and production build. The full upstream suites were last run during onboarding.

Home slice verification passed 354 focused frontend tests, a 26-test rerun after adding the prescription review disclosure, the type check, source-string audit and production build. Chromium renders used a 430-pixel viewport and synthetic data. The offline workflow test disables fetch. Physical device and laptop acceptance remains deferred.

Mid-session verification on Node 26 passed 879 focused frontend tests across 50 files, including the active-store guard and simulated native restart. The frontend type check and production build passed. A synthetic Chromium smoke test at 430 pixels opened the native Workout menu, previewed a substitution after equipment loss and applied it under the same workout ID in light and dark themes. Physical Android and laptop validation remains deferred.

Rehabilitation slice verification on Node 26 passed 85 focused frontend tests, 29 API persistence and sync tests, all 218 MCP tests, the frontend type check, locale audits and a production build. The 430-pixel Chromium production smoke test blocked API requests and verified a due dose, native launch, a zero-minute adaptation and preservation of the same workout ID and completed set in both light and dark themes. The broader frontend run was stopped after two media-sync test failures. Both cases passed in the focused rerun. The broader API run was stopped after the focused sync tests passed. Physical Android and laptop acceptance remains deferred.

The upstream-facing changes are optional selection hooks in the native session builder, preview invalidation at the existing one-off launch, and feedback when the native Workout rejects a coached set tick. Scheduling and status derivation live in the local fitness-coach extension and reuse the existing prescription events and workout records.


## Multidisciplinary exercise tracking

Configure synthetic exercises through the existing versioned prescription and goals records. The exercise ID must exist in openGym. Standard reps, standalone timed holds, unilateral reps, left/right timed holds, loaded distance and cardio use the native workout rows and controls. The native rep-hold guide is available with `repHold` in whole seconds. Use `stimulus` on an approved exercise and on goals that require that stimulus. For example, give a squat jump and squat mobility drill separate IDs and stimuli even when both exercise definitions target the quadriceps. Muscle and equipment data still inform selection and recovery. One exercise can earn qualifying credit for multiple goals in a workout with a single time cost.

| Native mode | Optional planned values | Required per-row caps |
|---|---|---|
| `reps` | `reps`, `side`, `repHold` | `maxReps` |
| `time` | `sec`, `side` | `maxSeconds` |
| `distance` | `m` | `maxMetres` |
| `cardio` | `min`, `speed`, `incline`, `level` | `maxSeconds`, `maxSpeed` |

All modes need `maxKg` and `maxRows`. Use zero load for bodyweight or cardio. These limits use recorded external load in kg, including the native dumbbell load convention. Cardio speed is km/h and incline is percent. Cardio can also use `maxMetres`, `minIncline`, `maxIncline` and `maxLevel`. The incline and machine-level bounds default to zero. Choose the optional `mode` explicitly to override the catalogue. Unilateral rep targets and caps are totals across both limbs. A timed unilateral prescription uses one row per limb. Its scheduled minimum must be even, with equal planned left and right doses. `minWorkRows` counts native working rows. A completed rep pair counts once toward the clinical minimum, while only the completed limb contributes to actual repetitions and volume if the workout ends mid-pair.

Scheduled doses can use the mode's `reps`, `sec`, `m` or `min` inside `rehab` as both the planned target and the per-row threshold for credit. Declare `mode` for scheduled time, distance or cardio. A shortened hold can be logged with its measured duration. It earns credit only for the dose it meets. A partial scheduled exercise that cannot complete its required rows within the approved dose defers for review. The optional symptom reduction can lower `maxKg`, `maxSeconds`, `maxMetres` or `maxSpeed`. The planner applies the stricter cap with progression off. An infeasible minimum remains deferred. Approved timed and rep exercises can use native progression when eligible. Distance and cardio use bounded planned values. Assisted exercise auto-planning remains open because a lower assistance value can increase effort.

Goals default to `sessions`. Other metrics are `sets`, `reps`, `volume` in recorded kg × reps, `duration` in seconds, and `distance` in metres. Performance targets use `bestDuration`, `bestDistance`, `bestLoad` or `bestSpeed` for the best completed row in the rolling window. Best load is in kg and best speed is in km/h. Use best measures with comparable exercises and conditions. Native cardio distance uses recorded kilometres when available or speed × minutes. Duration uses recorded timed and cardio rows. The optional `qualifyingDose` is the minimum contribution from one completed row in the goal's units. Use `qualifyingMetric` to require a different measurement for credit, for example 30 seconds of duration before a workout counts toward a session goal. Session credit is awarded once per workout. Coached records retain the exercise's approved stimulus in the native target. Older records use the current configured stimulus for the explicitly linked exercise ID. Warmups and unchecked rows earn no goal credit. Older goals and workout rows continue to work without stimulus metadata.

Performance measurements such as jump height, balance quality and joint range of motion have no native row field in this slice. External activity capture and Health Connect provenance remain the next slice. Verify the native workout, timer and device sync when physical testing resumes.

Multidisciplinary verification on Node 26 passed 192 focused frontend tests, followed by a 46-test rerun of the coach and native Home/workout paths after the final timed completion guard adjustment. The 24 API sync tests, frontend type check, locale audits and production build passed. The broader frontend run was stopped after failures under concurrent test load. The observed failing cases passed in the focused rerun. The native workout test exercises the timed hold control with network calls disabled. A 430-pixel production Chromium smoke test blocked API requests, started the native timer, recorded a measured early stop, and adapted the same workout while leaving the rehabilitation dose incomplete. Physical testing remains deferred.
