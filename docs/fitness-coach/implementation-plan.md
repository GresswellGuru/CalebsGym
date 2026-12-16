# Implementation plan

The [specification](specification.md) defines phase acceptance. The approved synthetic first slice exercises part of phase 3 in Cloud while physical gates stay open.

| Order | Slice | Acceptance |
|---|---|---|
| 1 | Synthetic local workout | Rolling completed coverage changes the selected exercise. Missing approval, infeasible time, unsafe progression and excess warmup rows block launch. One-off launch uses the normal workout route and records actuals. Restart from the native persistence boundary restores one copy with the same completion flags. |
| 2 | Device baseline, then persisted check-in | Pair an Android phone with the private laptop deployment. Stock workouts survive airplane mode, app restart, laptop return and backup restore. Persist synthetic multi-goal mappings and versioned approvals, plus pain/swelling/unknown. Check stale and simultaneous changes and conflict review. |
| 3 | Protected Home launch and remaining work | Test 15/30/45/60 minute sessions. Respect prescribed timing, minimum dose, exercise dependencies, workload caps and approved symptom rules. Shortening or adapting a session validates all new prescription rows and preserves completed rows. Show infeasible rehab and shortfalls. Verify native history, dark mode and touch accessibility. |
| 4 | Qualify and import activity | Verify relevant Health Connect readback and import retries on Android. Capture missing activities with provenance and corrections. Demonstrate that cycling affects recovery without automatically counting toward a strength goal, and that multi-goal credit consumes the workload once. |
| 5 | Personal HQ and calendar | Verify a private authenticated round trip or the private Drive fallback. Protect approved writes with idempotency, stale revision handling and audit attribution. Test normal chat, Voice availability, dictation, calendar constraints and material-only weekly review. |
| 6 | Reliability and usability | Check sleep, reconnect, time zones, migration, rollback and restore including extension records. Measure added daily overhead against one minute. Confirm least privilege, licensing and no required paid services. |
| 7 | Real program | Agree real priorities, goals, exercises and limits conversationally. Confirm clinician restrictions and approvals before activating the program. |
