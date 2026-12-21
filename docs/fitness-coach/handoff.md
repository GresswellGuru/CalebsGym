# Development handoff

## Intelligent trainer completion planning

The approved [current-state audit](intelligent-trainer-audit.md), [product specification](intelligent-trainer-spec.md), [dependency-ordered backlog](intelligent-trainer-tickets.md), [Herdr execution prompt](intelligent-trainer-execution.md) and [deployment acceptance plan](intelligent-trainer-deployment.md) describe the next integration programme. The owner approved the specification, backlog, execution workflow and deployment plan on 20 December 2026, with refinements recorded in the specification. T01 is implemented and independently reviewed and approved at `aa8a32e866c6630cdc869c3871de846bff043a3c`. T02–T09 are integrated and verified. The intelligent trainer remains undeployed.

### T01 review checkpoint — 20 December 2026

Planning approval commit `9f07d2181f99f41acdf158c7aa83cd62d7fd76e7` records the owner amendments. Original remote stage commit `4548edced82d8cab47c0bdb0fb3e86aa72ac12b8` was cherry-picked as `081a49c9f` after planning, with identical stable patch ID `811f93bdb28f4fefb4e1347408c4236be8614bae`. The new HTTP regression verifies authenticated read-scope discovery, account isolation, calendar parity, invalid anchor rejection and unchanged profile through the public API. It failed on the planning baseline because the tool was absent and passed after integration. Node 26.13.0: `node --test --test-concurrency=1 test/rehab-stage-review.test.js test/server-tokens.test.js` from API passed 16 tests; `npm test -- --maxWorkers=1 --testTimeout=15000` from MCP passed 221 tests across 13 files; `npm run check:node-loadable` passed. Links, ticket dependency order and diff whitespace checked. No deployment or live changes.

The review tool is still read-only and uses caller-supplied stage/anchor data. It cannot establish prescribed-dose completion, persist or activate stages, replace fixed-week schedule advice, or automatically advance the programme. T02 and T03 are integrated, with their shared occurrence/evidence interface coordinated. T04, T08 and T09 can proceed. T04–T06 connect native scheduling and qualification to conditional transitions. Mixed-version and physical acceptance remain later ticket gates.

The [original v1.0](specification.md) is stored unchanged. See the [traceability](reuse-and-gaps.md), [source audit](upstream-audit.md), [architecture](architecture.md), [implementation plan](implementation-plan.md), and [setup](tooling.md).

The first slice launched and logged a validated synthetic workout. The second slice stores goal minimums and ideals, exercise approvals, and recovery check-ins in the native profile. The coached launch reads only persisted inputs. The real store and simulated Capacitor filesystem restore both coaching data and a completed workout while networking is disabled. Authenticated API tests verify stale revision rejection and event retention across retry and legacy omission.

Use normal profile updates to append events. Competing clinical revisions block coached launch until their heads are explicitly reviewed. An uncertain symptom rule leaves its affected exercise out, while configured reductions rebuild with progression off and check all realized rows. The first two slices use straight rep prescriptions and session-count goals. The third slice brings check-in, time presets and custom duration, preview and guarded native launch to Home. It remembers only the duration preference on the device. The fresh-check-in path is three button taps from Home using remembered time, or four with a different preset. A new check-in adds two field selections. New coaching copy is currently English. The multidisciplinary slice extends the same native launch and adaptation paths to exercise-specific metrics.

The pinned upstream baseline had two reproducible StreakCalendar failures at a month boundary. Calendar code remains outside these changes. See the first-slice commit and onboarding history for full baseline checks.

## Calendar rehabilitation programme (T02)

A signed-in owner can open the programme editor from Home, enter clinician source, fixed time zone, effective and validity dates, stages, explicit independent anchors, linked progression-off routines, confirmed or unknown doses, holds and transition authority, review the preview, and confirm a versioned prescription revision. Existing clinical heads are reviewed before resolution. The current stage and today’s due/held blocks use the same persisted calendar function in Home and Personal HQ. Unknown or invalidated routine links are held. Prior limits, prior block dependencies, original expiry and displaced schedule context are retained within the revision. Incompatible old synced clients read empty exercise approvals, while ordinary actual logging remains available. The release must ensure old clients have upgraded or received the hold before activating real clinical programmes.

T04 must consume `prescription.programme`, `programme.occurrences` and the preserved `priorLimits`, `priorBlocks`, `priorValidUntil` without weakening clinical caps or reviving expired approvals. Occurrence identity is `revisionId:activationId:blockId:programmeLocalDate`; the block dose is explicit or null (unknown), and `status` is due or held pending actual qualification. Programme revisions and transitions retain earlier actual attribution. The transition rule is a documented, explicitly authorised from/to stage, period and recovery/tolerance requirements; incomplete conditions must hold. T02 does not execute a calendar dose or transition. New coaching copy follows the existing English coaching UI until T10 localisation; real Android and live connector acceptance remain T12.

## Training evidence qualification (T03)

Native History and scoped Personal HQ history batches support reasoned test/invalid classifications. These disclosures preserve actual records while excluding them from progression, recovery, goal credit, clinical review and applicable recommendations. `eligibleEvidence(record)`, `measuredWork(row)` and `recordedWork(row)` are the shared qualifications. Genuine no-progression actuals still count when otherwise eligible. Approved actual corrections preserve their audit, target and original activity identity across stale client writes; irreconcilable values remain visible in an explicit hold for review and cannot silently regain coaching credit. T04 and subsequent review tickets must use this evidence contract. Integration tip `253231cd3731b31ef2993277d5ab04afa026b86a` passed frontend 663/663, API 87/87, MCP 222/222, typecheck and locale checks. Independent implementation review completed; physical acceptance remains T12.

## Initial session equipment adjustment (T07)

The Adaptive workout equipment checklist changes temporary availability for a single session. Personal HQ can pass the same `unavailable` equipment-name list in `recommend_workout`. The planner excludes those exercises and dependent work using existing clinical bounds and prescription timing. Native launch revalidates budget, equipment, recovery and the proposed rows, and the running session retains its temporary equipment exclusions for adaptation. The integrated code tip is `cef2faf7fc59fbbd5f6cb63f6247a0b06855d884`; native 70/70, nearby equipment/session-builder 67/67, MCP 221/221, typecheck, locale and plain-Node import checks passed. Independent review and release acceptance remain pending. This change requires no private configuration or gym profile migration.

## Native calendar workout and historical attribution (T04)

`currentLimits(state, now, active?)` projects existing programme and prior clinical guardrails, derives current occurrence evidence and makes due calendar exercises available to the normal deterministic planner. `planFromProfile` adds exact calendar dose rows to native guarded launch and adaptation. The immutable `entry.target.calendarOccurrence` link records `id`, `revisionId`, `activationId`, `blockId` and programme-local `day`; native finish and sync retain it. A finished partial attempt never creates catch-up rows. Existing standalone legacy elapsed prescriptions remain supported. Unsupported or expired prior approvals, unknown doses and unavailable equipment are held or deferred. A current stage revision cannot reinterpret earlier recorded rows.

Home, preview and adaptation and Personal HQ use the same `calendarProgress` results. Historical `fitness_history` returns `calendarOccurrences` with the original revision, date, opens/closes, actual counts and status, and separate `calendarReports`. `log_fitness_history` can append a `calendar-rehab` attestation (completion credit only with explicit `allowReportedCompletion`) or a narrowly scoped `calendar-attribution` linking an exact existing dated workout exercise or measured cycling activity. Native Home also permits the signed-in owner to select an existing precisely timed cycling activity and confirm its link, including offline. Ordinary cycling never silently fulfils a clinical occurrence. Invalidated records, duplicate/competing links and excess dose block clinical qualification; measured evidence remains auditable. T05 should consume `calendarProgress` or historical `calendarOccurrences` with original revision and separate reported status, and add tolerance and recovery evidence rather than inferring readiness from calendar ticks. The historical read interface derives state without writing. Final physical device and live profile acceptance remain T12.

## External activity reconciliation (T09)

Native activity details retain the provider identity, recording method, source timestamps and available offsets. Date-only manual reports with possible imported matches stay visible and separate until the owner confirms the same or a distinct session; numerical credit holds the unresolved possible duplicate while explicit reported hard effort can hold progression. Native and Personal HQ corrections share audit and original matching identity. An irreconcilable same/distinct decision is shown as needing review with the uncertain credit held. Aggregate date ranges and entirely unknown dates are stored as historical reports, visible in History and Personal HQ, and remain qualitative with no inferred occurrence or dose. The Health Connect read setting remains opt-in; revocation reports the permission error and retains existing history and manual entry. Android Java compilation passed and synthetic bridge/History tests passed. Independent review corrected contradictory match handling across all implicated groups, preserved stable provider identity and added explicit review decision replay. Integrated code tip `845cf38c1`, combined native tests 175/175 and MCP 225/225 including 17 authenticated HTTP tests. Actual S22 and live connector acceptance remain T12.

## Device and deployment acceptance

Start with the [phone-only Android checklist](android-acceptance.md). Its local checks can run on the Galaxy S22 during travel. The connected checks below need the private laptop or Personal HQ.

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

Use the goal and prescription fields below to configure native exercise tracking and see [activity capture and goal qualification](#activity-capture-and-goal-qualification) for credit from outside the gym.

Persistence slice verification on Node 26 passed 398 focused frontend tests, 29 focused API tests, the frontend type check and production build. These counts describe the persistence slice. See the release review for full-suite results.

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

Performance measurements such as jump height, balance quality and joint range of motion have no native row field in this slice. External activity follows the configuration in the next section. Verify the native workout, timer and device sync when physical testing resumes.

Multidisciplinary verification on Node 26 passed 192 focused frontend tests, followed by a 46-test rerun of the coach and native Home/workout paths after the final timed completion guard adjustment. The 24 API sync tests, frontend type check, locale audits and production build passed. The broader frontend run was stopped after failures under concurrent test load. The observed failing cases passed in the focused rerun. The native workout test exercises the timed hold control with network calls disabled. A 430-pixel production Chromium smoke test blocked API requests, started the native timer, recorded a measured early stop, and adapted the same workout while leaving the rehabilitation dose incomplete. Physical testing remains deferred.


## Activity capture and goal qualification

From Home, open **Choose a different workout → Log an activity**. The calendar day sheet uses the same form. Select the activity and save. Ride, swim, walking, skateboarding, physical work and other sport all work with a blank duration. Duration presets and optional details allow a local start time, rough effort and a note. History opens the existing entry for correction or removal. Enter a start time when the same session may also arrive from a tracker.

The existing openGym profile keeps activity reports in its stamped activity map. Health Connect continues through the optional sport read. An explicitly started or manually entered Android walking session can come through, subject to the existing five-minute and overlap filters. Generic skating is only classified as skateboarding when the record is explicitly titled that way. File imports preserve available provider attribution and timestamps. Health reports keep the source record ID, origin, client ID, start, end and recording method when supplied. Imported heart-rate fields are retained when supplied by the source. The Android exercise-session read uses the existing exercise permission and returns session fields.

Stable source/request identities handle exact replays. Timed reports of the same sport are reconciled once for History, load and goals. A close match across sources requires overlapping intervals when the starts differ, within five minutes. Two manual reports need the same start and duration. The native map retains the original reports so sync can preserve provenance. For timed corrections and deletions, the original matching fields let late copies converge on the corrected or removed session. Date-only entries without a shared identity remain separate because a date and sport alone cannot identify a session. Correct or remove the extra entry in History if needed. A timed match is still a heuristic. Physical Android and laptop readback, permission and sync acceptance remains deferred.

### Recovery and credit

Known sport and duration feed openGym’s existing approximate per-muscle recovery model. Explicit rough effort can adjust that estimate. Recent hard reports, demanding work and most duration-less sports with unknown or higher effort can pause coached progression for the next day. Walking and yoga with unknown duration only pause progression if marked hard. Physical work and duration-less reports use the qualitative recovery rule. The existing activity recovery setting controls both effects. Activity load applies once per distinct session regardless of how many goals it contributes to. All coached approval, symptom and rehabilitation checks still apply.

Activity credit is opt-in on an existing goal. Use `stimulus: 'conditioning'` or `'skill'` and an `activity` rule. Supply the agreed sport codes and minimum minutes. An optional `minEffort` of `easy`, `moderate` or `hard` requires an explicit effort at least that high. Heart rate alone does not infer effort. For example, add this rule to a cycling conditioning goal:

```js
{
  stimulus: 'conditioning',
  metric: 'sessions',
  activity: { sports: ['ride'], minMinutes: 30, minEffort: 'moderate' },
}
```

Activity credit supports sessions, duration in seconds, distance in metres, best duration and best distance. Existing qualifying metric and dose thresholds also apply, using those same units. Duration thresholds require a recorded duration. A ride can count toward multiple matched conditioning goals and still enter recovery only once. Strength and scheduled rehabilitation credit require qualifying native workout rows. Exercise approval stays in the prescription.

### Personal HQ capture contract

`captureManualActivity(state, { id, at, activity, via })` is the local write entry point inside the normal profile update. Supply a stable request ID and capture timestamp `at`, and an activity with its local date `d` and sport code. Optional fields include start time `activity.at` in epoch milliseconds, `min`, `effort` and `note`. `via` records the caller, such as `sheet` or `personal-hq`. The same ID is a no-op on replay, including after removal. The authenticated Personal HQ integration now uses this same entry point.


### Activity slice verification

Node 26 passed 641 focused frontend tests and 37 focused API tests, plus type checking, locale audits and the production build. The simulated Capacitor filesystem restored a duration-less activity after an offline restart. An opted-in synthetic Android bridge replay retained origin, client ID and timestamps with one visible session. Synthetic sync cases covered late reports after correction and deletion. Chromium at 430 pixels blocked API requests and verified capture with a blank duration, recovery feedback and native workout launch in light and dark themes. The Android build and physical Health Connect readback remain unverified in Cloud.


## Authenticated Personal HQ

The [integration contract and Project instructions](personal-hq.md) describe the tools, scopes, approval review and laptop trial. The regular user session reviews a signed proposal in CalebsGym and the scoped connector presents the signed approval at the revision the owner saw. Approved changes update existing adaptive goal priorities and targets. Clinical constraints stay in the versioned prescription and scheduled rehabilitation goals require their own clinical review. Activity and recovery share the native sync records with the offline application. Exercise actuals reuse the native MCP logger and its separate Workouts grant.

The real MCP SDK and API exercise a synthetic snapshot, activity capture and retry, a recommendation changed by the captured data, recovery capture, rejected forged approval, a protected goal, revision conflicts, owner-approved apply and replay, same-profile scoped exercise logging and two-profile isolation. The SDK OAuth test exercises scope discovery and refresh. The native Home and simulated Capacitor tests exercise planning and durable local capture while offline. Node 26 verification passed 219 MCP tests, 78 focused API tests and 110 focused frontend tests. The bare-Node MCP import check, frontend type check, locale audit and production build passed. New review strings use English fallback.

Live OAuth and tool use in the Personal HQ Project, actual subscription rights, calendar and scheduled automation behavior, and the laptop/device checks remain open. No public endpoint was created. Use the synthetic dataset for the first private laptop trial.


## Functionality gap closure

- Configure an assisted rep exercise with `assistanceKg`, `minAssistanceKg`, `maxKg`, and normal rep/row caps. In this mode all three load fields describe machine assistance in kg. Native progression reduces help when approved and realised rows stay within bounds. An assisted symptom reduction uses an explicit higher `minAssistanceKg`. Timed and per-limb assisted modes are deferred.
- Add `measurement: "jumpHeightCm"` or `"rangeOfMotionDeg"` to a coached exercise. Record actuals in the native set menu. Use `bestJumpHeight` or `bestRangeOfMotion` goals for measured progress. Add `progressionMinimum` in the same units and opt into progression to qualify measured work for the native policy. Blank measurements remain absent. This slice covers plain rows, with per-limb measurement UI and dedicated charts deferred.
- The activity edit sheet shows possible imported matches for a manual date-only report. Choose the pair if known. Provenance is retained and uncertain aggregate reports stay out of workload calculation.
- The Personal HQ history lookup and atomic batch support backdated actuals, reported rehab and scoped corrections. Routine logging and clear corrections use the connector without another owner review. Native deletion and significant history rewrites require confirmation. Historical rehab reports describe completion status and leave measured work unavailable. Version gaps and conflicts must be reviewed. See the [integration guide](personal-hq.md#retrospective-logging-and-corrections).
- The release review tracks full regression and security verification. Live ChatGPT, device testing, backups and production deployment remain separate acceptance gates. Candidate matching across different imported providers is heuristic; date-only activities with no evidence of a match remain separate. Retrospective batches use fixed UTC offsets, so split periods containing time-zone transitions.

Verification on Node 26 passed 219 MCP tests, 72 focused API tests and 227 frontend tests, including offline durability. The frontend type check, production build and plain-Node MCP import check passed. New UI copy uses the English fallback.

## Release review

Use the [release-readiness assessment](release-readiness.md) for the current Android decision, verification results and outstanding device gates. The historical API regression covers two prescription and goal versions, atomic rejection, same-mode corrections and concurrent retries. The dependency fixes are in the three application lockfiles. Keep production data and credentials out of browser seeds, support logs and ChatGPT trials.

## Android sideload acceptance kit

The [Galaxy S22 checklist](android-acceptance.md) records the exact source revision, signer and SHA-256 for the full and compact 1.4.7 sideload debug builds. The phone download keeps all stills and the two catalogue clips used in this trial. Use **Use on this device** and a single [synthetic backup import](android-acceptance-backup.json) to enable adaptive Home. The fixture keeps coaching data in the native profile and deliberately begins without a recovery observation. The backup import, calm and restrictive previews, and offline launch are covered by the Home regression. No runtime source change was needed.

Use the P0 offline checklist first. Health Connect import requires an isolated synthetic source and can remain blocked while the local checklist runs. Pairing, durable upgrades, offline-to-server reconciliation and live Personal HQ remain separate tests. Retain the test signing key privately when an in-place test update is needed.

## Laptop deployment preparation

Owner reports provisional acceptance of the installed Android APK and confirms physical Health Connect and daily health reads. Real sporting activity import remains deferred. For deployment use the [laptop quick-start and physical checklist](laptop-quick-start.md), [recovery and maintenance guide](laptop-maintenance.md), and [Personal HQ connector preparation](personal-hq-connection.md). The Compose override uses the existing services, keeps the default listener on loopback, and leaves the built-in AI Coach and remote MCP off in a fresh installation. Production hosting and live Personal HQ are still open.

The Cloud lifecycle drill passed fresh install, signup sealing, repeated install, restart, persistent profile reads, backup readback, truncated-archive rejection, the daily skip, update and rollback, and clean restore into a second Compose project. The restored password login returned the exact synthetic workout, custom exercise and coaching event state plus a byte-identical uploaded image. Update and rollback switched between two release tags with the same tested application contents, so this verifies orchestration and rollback data handling. Cross-version schema migration, host reboot, scheduled jobs and physical Android network switching still need laptop acceptance.

Cloud Docker 29.9.2 pulled the base images but the unchanged build reproduced HTTP 403 at the Alpine indexes. The network grant was unavailable. Temporary API and MCP images omitted the blocked Alpine upgrade and used the Cloud CA as a BuildKit secret for npm. The synthetic web runtime reused nginx with the successful host production frontend build and omitted the bundled catalogue media to fit Cloud storage. Production Dockerfiles and dependency locks were left intact. Focused tests passed 34 API account/token tests, 12 real loopback MCP/OAuth tests and 160 frontend sync, pairing and offline tests. The frontend production build, type check and native localization check passed. This evidence covers the synthetic lifecycle and existing MCP protocol contract. The unmodified production images and live ChatGPT OAuth/Project availability remain open.

## Conditional stage transitions (T06)

Independent review and native integration verified at code tip `ca739572c59c9a5790fd7f7c3695f9b655945b91`. Clean native sync evaluates authorised review-ready evidence against the current server revision and reset epoch, with stable transition identity and next-local-day activation. Reviewed explicit approval uses the signed owner workflow after syncing the device. Pause, reverse and resume preserve prior actuals. Corrections and delayed adverse attribution or recovery evidence hold affected work; the shared recovery predicate follows the applicable clinical limits. Native integration 65/65, API 23/23, authenticated MCP HTTP 19/19 and TypeScript passed. T10 can integrate the daily trainer UI, T11 verifies integrated client parity, and T12 retains physical mixed-version and release acceptance. No live changes.

## Daily trainer (T10)

Independently reviewed and integrated at `9fe1a18f3875f719bbb5022530caef951afc8a5c`. Home displays recovery freshness, current recommendation, stage and dose status, goal progress and transition controls. Direct start uses the existing guarded native launch; adjustment and recovery reuse the existing adaptive sheet. Native integration Home, durable storage and Portuguese-Brazil locale regressions passed 39/39; locale coverage (29 packs) and TypeScript passed. Synthetic phone-sized Chromium light/dark and direct Workout launch passed in the ticket worktree. T11 is ready for integrated cross-client verification; physical acceptance remains T12. No deployment or live profile changes.

### T11 — Shared snapshot and cross-client regression

Home and Personal HQ now share the deterministic daily snapshot. Connector freshness explicitly leaves device-local evidence unknown. A real authenticated fourteen-day scenario verifies concurrent sync and correction, and native simulated storage preserves offline symptoms after restart. Concurrent connector writes exposed an immutable fitness-event merge bug, fixed in both native and API stamp handling. T12 retains the physical device and approval gates.

Independent integration verification at `ad05af06a5afc3f5b78b0655be51aa0bfad2d430` passed native Home, durable storage and sync tests 126/126, API token and sync tests 32/32, and authenticated MCP HTTP tests 20/20. T12 release preparation can proceed using isolated synthetic instances. Live deployment and private configuration require owner approval.
