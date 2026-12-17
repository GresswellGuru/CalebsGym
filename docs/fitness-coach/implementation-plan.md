# Implementation plan

The [specification](specification.md) defines phase acceptance. The first two synthetic slices exercise local planning and persisted inputs in Cloud. Physical Android and laptop gates are deferred while the user is travelling.

| Order | Slice | Acceptance |
|---|---|---|
| 1 | Synthetic local workout | Rolling completed coverage changes the selected exercise. Missing approval, infeasible time, unsafe progression and excess warmup rows block launch. One-off launch uses the normal workout route and records actuals. Restart from the native persistence boundary restores one copy with the same completion flags. |
| 2 | Persisted goals, approvals and check-ins | Implemented and verified in Cloud with synthetic data. Offline restart restores goal priorities, minimum/ideal targets, versioned exercise caps and timestamped pain/swelling. Priority and rolling session history change selection. Unknown or stale data restrict affected work. Client merge and authenticated PUT preserve concurrent records and require review for competing prescriptions. Physical device/laptop gates are [deferred](handoff.md#device-and-deployment-acceptance). |
| 3a | Protected Home check-in and launch | Implemented in Cloud. A configured profile can reuse or update a check-in, select time, review the realized session and launch it offline. Unit, date or entry changes invalidate the preview. The existing workout flow records completion and informs the next proposal. |
| 3b | Protected remaining workout | Implemented in Cloud with synthetic data. Review time, symptoms, skips and equipment from the native workout menu. Revalidate every proposed row against current approvals including warmups, progression, row caps and a configured exercise minimum. Preserve completed sets, timers and workout identity. Test 15/30/45/60-minute adaptation, stale reviews, infeasible minimums, native history and offline restart. Physical accessibility and timing checks remain deferred. |
| 3c | Prescribed rehabilitation timing and dependencies | Implemented for synthetic straight-rep prescriptions. Optional recurring windows, recovery and same-workout exercise or block dependencies apply at Home launch and native adaptation. Actual sets distinguish completed, partial, missed and deferred doses. Infeasible work is flagged for clinician review without carrying forward volume. See the [configuration contract](handoff.md#prescribed-rehabilitation-timing-and-dependencies). |
| 4 | Qualify and import activity | Verify relevant Health Connect readback and import retries on Android. Capture missing activities with provenance and corrections. Demonstrate that cycling affects recovery without automatically counting toward a strength goal, and that multi-goal credit consumes the workload once. |
| 5 | Personal HQ and calendar | Verify a private authenticated round trip or the private Drive fallback. Protect approved writes with idempotency, stale revision handling and audit attribution. Test normal chat, Voice availability, dictation, calendar constraints and material-only weekly review. |
| 6 | Reliability and usability | Check sleep, reconnect, time zones, migration, rollback and restore including extension records. Measure added daily overhead against one minute. Confirm least privilege, licensing and no required paid services. |
| 7 | Real program | Agree real priorities, goals, exercises and limits conversationally. Confirm clinician restrictions and approvals before activating the program. |


### Tracking and goal coverage backlog

Extend completed-workout qualification to duration, timed holds, unilateral work, distance, conditioning and performance measures. Reuse native row shapes and units. Each new metric needs tests for qualified dose, completed versus planned work, per-goal attribution, unit conversion and final clinical bounds. Keep activity load distinct from qualifying goal credit.
