# Intelligent personal trainer — build backlog

Status: approved 20 December 2026. T01 implemented and independently approved; T07 integrated and verified; other ticket statuses are recorded below. IDs are stable local tracker keys. Each ticket owns a user-visible behaviour and can be reviewed independently. See [specification](intelligent-trainer-spec.md) for shared invariants and acceptance IDs, [audit](intelligent-trainer-audit.md) for evidence and [execution prompt](intelligent-trainer-execution.md) for the Herdr workflow.

## Order and integration rules

Integrate T01 first, then T02 and T03. T02 and T03 can run concurrently from T01 with an agreed occurrence/evidence interface; integrate T02 before T04. T07 can proceed independently after T01; use separate worktrees and coordinate planner changes. T08 and T09 can proceed independently after T03 with agreed eligibility interface, avoiding concurrent edits to the same planner files. T05 follows T04 and T03; T06 follows T05. T10 integrates the daily experience after T04–T09. T11 verifies the entire cross-client journey after T10; T12 is the release gate. Worktree isolation does not remove dependency checks or integration regressions. Serialise edits to shared profile, planner and token contracts when they overlap.

Every ticket must retain existing data and upstream behaviours, use synthetic fixtures, start with the highest relevant failing public-behaviour test (for existing behaviour already passing, establish a regression and identify the missing contract), run nearby suites, review safety/compatibility, update ticket status/evidence and commit only the requested slice. Tests and review evidence must be captured per AGENTS.md. A ticket cannot pass merely because its code compiles. No live profile writes, deployment or clinical configuration during development tickets.

## T01 — Integrate the existing stage-review capability

**Status: implemented and independently reviewed and approved (20 December 2026), at `aa8a32e866c6630cdc869c3871de846bff043a3c`.** Planning baseline `9f07d2181f99f41acdf158c7aa83cd62d7fd76e7`; existing branch commit integrated as `081a49c9f` with identical stable patch ID. Authenticated HTTP regression failed before integration (tool absent) and passed after integration. API stage-review and token tests 16/16, full MCP suite 221/221 in 13 files, plain-Node MCP import check passed on Node 26.13.0. Documentation links and dependency order checked. No deployment or live profile writes. See handoff for scope limits. T02 and T03 are the next dependency-ready tickets after review.

- Outcome/problem: Personal HQ can inspect existing read-only stage review and fixed day parity; undeployed work must become the integration baseline without recreation.
- Dependencies: approved backlog; kickoff `d21724eb216e99b778502f90535fa22e1f524cef`; verify current branch ancestry and remote stage commit `4548edced82d8cab47c0bdb0fb3e86aa72ac12b8` before integration.
- Reuse/context: `api/coach/core/rehab-stage-review.js`, `api/test/rehab-stage-review.test.js`, `mcp/src/personal-hq-tools.js` and branch documentation. Fast-forward or cherry-pick exactly once according to actual ancestry; preserve later commits if present.
- Scope: integrate branch, add missing authenticated MCP discovery/read regression against existing review tool, document its transient inputs and limitations. No automatic activation or new recurrence implementation.
- Acceptance/tests: review is read-only, independent anchors and calendar boundary verified, no medical clearance or mutation from review, grant isolation and invalid inputs checked. Run branch test, API token and MCP HTTP suites. A3/A4 precursor.
- Compatibility: existing requests and profiles remain valid; branch accepts caller-supplied inputs until persisted state is integrated. Done when branch ancestry or equivalent verified diff is recorded, tests captured, existing connector contracts retained and reviewed commit available.

## T02 — Persist calendar rehabilitation and today's stage

- Outcome/problem: active stage and due schedule survive restart/sync and are visible without constructing routine arguments.
- Dependencies: T01. Coordinate occurrence identities with T03.
- Reuse/context: `fitness-profile.js`, `rehab-rules.js`, `rehab-stage-review.js`, `profile.js`, `sync-merge.ts`, `sync-stamps.js`, Home and MCP summary.
- Scope: extend versioned profile with programme revisions, active stage, confirmed/unknown doses, block links, transition-authorisation representation, holds, effective date and independent calendar anchors. Reuse date-only parity calculation. Use fixed programme time zone, independent anchors and legacy elapsed windows. Suppress old fixed-week rehabilitation schedule indicators and recommendations that compete with active programme; preserve ordinary actual-work logging. Expose concise current stage and today's due block statuses in existing Home entry and MCP summary. Practical authenticated owner workflow for programme creation, revision, activation and private configuration through validated fields, preview and confirmation, without manual JSON/database editing; synthetic fixtures only during development; no automatic advancement or workout integration in this ticket.
- Acceptance/tests: daily/alternate/split blocks and cycling can differ; cross Sunday, year and DST, missed dates do not shift anchor; unknown doses held; restart and concurrent clinical revisions preserve stage/hold or visible conflict. Legacy elapsed-window fixtures unchanged; old fixed-week rehab schedule cannot compete; authenticated owner can create/revise and confirm programme without manual data editing. Test shared daily state, Home read, native durable and sync parity plus authenticated read. A1/A3/A4/A11 partial.
- Compatibility: additive event fields and safe handling of absent programme or unresolved new revision; verify old Android clients cannot erase clinical events or misrepresent active programme; gate incompatible coached paths while retaining actual logging; existing routine IDs and history retained. Done when native and MCP derive same daily stage from persisted state and legacy profiles still work.

## T03 — Qualify, exclude and correct training evidence

**Status: implemented, acceptance verification complete in ticket worktree; integration review pending.** Baseline `f0e907b5924b07cb870b4f3ef82f50be69ec26c7`. Native History and scoped historical batch support explicit, reasoned test/invalid classifications. Original records remain; classification and correction audit persist across edits and sync. Planning, native progression, clinical review, recovery, activity credit and ordinary coach recommendations exclude invalid records. Qualified activity groups derive measurements from eligible sources. Valid no-progression records still supply actual evidence. Legacy native cardio recovery estimates retain their existing fallback; clinical dose credit still requires measured working rows. Synthetic API stage/token tests 18/18, expanded API coach/queue/sync tests 83/83, MCP 221/221, frontend expanded retest 512/512, native adjacent checks and typecheck recorded in ticket evidence. No private configuration or deployment.

- Outcome/problem: invalid test records and ambiguous reports cease to influence progression, rehabilitation, goal credit and recovery while genuine clinician-limited actuals remain recorded.
- Dependencies: T01; coordinate shared eligibility contract with T02.
- Reuse/context: native History and stamped deletions, `history/lookups.ts`, `finish-workout.ts`, `metrics.js`, `plan.js`, `rehab.js`, `personal-hq-history.js`, existing excludeFromProgression/noProg.
- Scope: explicit invalidation/test classification and audited targeted correction via history and narrow authorised connector operation; central evidence qualification applied to all relevant consumers, including stage review. Preserve reported/unmeasured and measured distinctions. Recalculate derived eligible evidence after correction. No broad deletion or bulk legacy classification.
- Acceptance/tests: mark synthetic erroneous workout/activity; it remains auditable but ceases contributing to all relevant decisions; valid noProg rehab still counts as actual where eligible; warmups/checkmarks without dose and unmeasured reports never become measurements; correction preserves unrelated records; repeat and stale correction safe. Test History/store, planner, authenticated history batch and sync retry. A4/A7/A8/A10.
- Compatibility: old flags retain original meanings, absent classification does not imply test; explicit legacy exclusions require owner evidence. Done when every listed consumer has a behaviour regression and both clients see matching correction.

## T04 — Complete today's prescribed work in native Workout

- Outcome/problem: due blocks drive actual sessions, with correct partial, missed and deferred state and no catch-up.
- Dependencies: T02, T03.
- Reuse/context: `rehab.js`, `plan.js`, `session-builder.js`, `session-start.js`, `adapt.ts`, `AdaptiveWorkout.jsx`, historical rehab report and workout finish seams.
- Scope: feed active calendar occurrences into planner, reuse native guarded launch, tag actuals with occurrence and prescription version, handle independent cycling and evidence rules, retain legacy elapsed-window scheduling. Compute qualifying actuals and authorised reported statuses, with remaining work only where allowed. Unknown prescription or prohibited replacement held. No new stage transition decision here.
- Acceptance/tests: offline launch daily/alternate block, record real rows and partial dose, preserve active workout and history after restart, no duplicate recommendation after completion, missed day expires, independent cycling remains due, later prescription does not reinterpret old actuals; unknown dose cannot launch; reduced session never invents catch-up. Test Home → Workout → History, deterministic plan/adaptation and native durability/sync plus historical API. A2/A3/A4/A6.
- Compatibility: old workouts may lack occurrence identity; preserve them and allow verified historical attribution without fabrication. Done when native actuals and MCP display the same occurrence statuses and regressions pass.

## T05 — Review a tolerated rehabilitation period

- Outcome/problem: user sees meaningful transition readiness and evidence rather than loose checkboxes or elapsed time.
- Dependencies: T03, T04.
- Reuse/context: T01 stage-review computation, `rehab.js`, `fitness-profile.js`, recovery freshness and historical observations, MCP review tool.
- Scope: derive review inputs from authoritative programme, qualifying occurrence statuses, genuine actuals, separate tolerance reports for relevant walking/cycling, configured observation adequacy and explicit next prescription. Replace unconditional existing-prescription hold with evaluated clinical conditions. Expose blocker/reason and attributed evidence on Home and MCP. Keep stage mutation out of this ticket.
- Acceptance/tests: documented synthetic tolerated period with all rule criteria yields eligible/review-ready; missing, uncertain, stale or concerning recovery, incomplete actuals, invalid record, unsupported dose, unresolved conflict and manual hold each block; no rule or unclear next stage requires clarification. Verify independent cadence, qualified warmups exclusion and corrected evidence. Test shared review, Home and real MCP read. A4/A5 precursor.
- Compatibility: legacy review calls remain safely read-only or receive clear migration response; no looser eligibility on old profiles. Done when readiness is reproducible from persisted evidence with understandable reasons and no medical clearance implication.

## T06 — Apply authorised conditional stage transitions

- Outcome/problem: routine clinician-authorised progression happens automatically, with notification and owner control.
- Dependencies: T05.
- Reuse/context: clinical event ancestry, signed proposal/review/apply and exact revision binding in `personal-hq.js`, `server.js`, `tokens.js`, sync model and T05 decision.
- Scope: automatic transition only under an explicitly verified rule and confirmed next prescription, evaluated during daily refresh/check-in/sync at agreed authoritative seam. Stable event identity, expected revision/reset epoch, atomic commit and retry. Expose transition rationale/notification and pause, reverse, resume; reversal preserves records, prevents immediate reapplication and never expands clinical restrictions. Explicit approval path for changes outside existing rule or requiring confirmation/clearance. Corrected evidence that invalidates a previous transition or a flare holds affected work for reassessment. No new clinical prescriptions or unrestricted automatic changes.
- Acceptance/tests: rule-authorised full evidence produces exactly one transition; new stage effective with correct anchors; parallel refresh and replay return same transition; stale revision, offline pending evidence and unsynced symptom reports, correction/flare, manual hold, uncertain next stage and unauthorised rule cannot advance; owner notification, pause/reverse/resume, historical attribution, signed explicit approval and scope isolation. Test real API/MCP, Home, sync concurrency and restart. A3/A4/A5/A8/A11.
- Compatibility: existing clinical profiles without conditional rule cannot auto-advance; old client must not erase stage/hold or silently widen constraints; verify mixed-version upgrade and reject incompatible coached changes while retaining ordinary logging. Done when automatic and explicit paths share the same hard constraints and auditable state; no duplicate transition and no extra permission beyond justified operation.

## T07 — Adjust initial recommendation to available time and equipment

**Status: integrated and verified (20 December 2026), pending independent review.** Baseline `f0e907b5924b07cb870b4f3ef82f50be69ec26c7`. Shared planner accepts an optional `unavailable` list of equipment names, applies it to native initial preview, guarded launch, remaining-work adaptation and MCP recommendations, and retains the choices on the active workout only. Approved equipment-free alternatives and deferred prescribed doses use existing planning rules. New recovery observations invalidate a prior preview even when its rows match. Planner red regression failed on the baseline; native planner, Home and durability tests 70/70, MCP full suite 221/221 and final HTTP suite 13/13, typecheck, locale and plain-Node MCP import checks passed. Integration code tip `cef2faf7fc59fbbd5f6cb63f6247a0b06855d884` also binds the reviewed requested minutes even when planned rows would match. On the integration branch the native suite passed 70/70, nearby equipment and session-builder suite 67/67, full MCP suite 221/221, typecheck, locale and plain-Node import checks passed. Browser/device release acceptance remains T10/T12. No deployment or live changes.

- Outcome/problem: user can request a useful session while travelling or short on time without editing routine/gym configuration.
- Dependencies: T01; coordinate planner interface with T04 and T10.
- Reuse/context: `planFromProfile`, `session-builder.js`, `adapt.ts`, `AdaptiveWorkout.jsx`, `recommend_workout` tool.
- Scope: shared transient request constraints for time and equipment through native preview and MCP; use approved appropriate substitutes, clinical caps, prerequisites and warmup validation; preserve existing session adaptation and actuals. No automatic new clinical substitutions or persistent gym changes.
- Acceptance/tests: brief budget, missing equipment, equipment-free and unavailable prescribed work yield appropriate recommendation/reason; same inputs native/MCP yield same decision; changed constraints/recovery invalidate stale launch; mid-session actuals preserved and omitted dose held/deferred. Test planner, Home/adaptation and MCP contract. A6.
- Compatibility: existing date/minutes request and remembered time continue; old clients omit optional constraints. Done when initial and remaining-work paths enforce identical approved constraints.

## T08 — Make all meaningful goals and measurements usable

- Outcome/problem: qualitative aspirations and multiple measurement modes guide training and provide credible progress without manual routine administration.
- Dependencies: T03; coordinate planner interface with T07/T04.
- Reuse/context: goal events, direct-edit tools, `metrics.js`, `measurements.js`, native progression and history, existing jump/range, timed/unilateral/cardio/assistance tests.
- Scope: qualitative goal opportunity links and factual participation/assessments, priority/approved targets, goal progress readback. Close meaningful missing per-side measurement and movement-quality actual capture; enable comparable mode-specific progression (rep, resistance, timed/distance/cardio and measurement thresholds) only under approved policy. Retain native supported modes; no chart rewrite or invented numeric goals. Where no approved progression policy, record actuals and maintain bounded dose.
- Acceptance/tests: overlapping measurable/qualitative goals prioritised appropriately with rehab first; factual undated/uncertain participation stays qualitative; measured actuals separate from targets, per-side and missing values preserved; noProg and clinical caps respected, comparable approved modes progress correctly, correction changes derived progress. Test goal edits, native History/Workout, planner/metrics and authenticated readback. A7/A10.
- Compatibility: existing goals, row units, assistance conventions and custom exercises preserved; additive optional actual fields, absent measures remain absent. Done when supported goal types are visible/useful and every new policy has an explicit behaviour regression.

## T09 — Reconcile external activity without over-credit

- Outcome/problem: ordinary sports, walking and manual conversational activity contribute accurately to goals/recovery and do not masquerade as prescribed work.
- Dependencies: T03; can parallel T08 with coordination on goal eligibility.
- Reuse/context: `activity-identity.js`, `manual-activity.js`, `activities.js`, `activity.ts`, `health-sync.js`, Android Health Connect bridge, `ActivitySheet.jsx`, history batch.
- Scope: close remaining provenance/uncertainty and mapping gaps using existing stable identity and overlap rules; support distinct dated and range/unknown reports; correction and explicit linking of ambiguous matches. Verify opt-in permissions, source records and appropriate qualifying credit. No guessed dates/duration/intensity or heuristic merger of ambiguous date-only reports. Real phone verification T12.
- Acceptance/tests: cycling, walking/hiking, skating and other sport manual/imported reports retain source and unknown fields; replay and known match count once; ambiguous match remains reviewable; correction survives late import; external activity influences eligible goals/recovery once but not clinical occurrence absent explicit authorised evidence; denied/revoked permissions preserve manual capture. Test activity UI/store, bridge adapter, planner and MCP history. A7/A8/A9/A10.
- Compatibility: existing provider IDs and manual history preserved; do not silently deduplicate old ambiguous records. Done when synthetic import and conversational capture agree with native history and eligibility rules.

## T10 — Show the coherent daily trainer on Android Home

- Outcome/problem: immediately see what to do, why, current stage, progress and recovery; start with minimal effort.
- Dependencies: T04–T09.
- Reuse/context: `Home.jsx`, `AdaptiveWorkout.jsx`, native Workout, shared daily state/recommendation, stage/review and goal interfaces.
- Scope: compact daily Home experience with start, adjust, check-in, due/completed/held states, stage/review/transition notification, priority goal progress and freshness. Guard launch after state changes; retain ordinary native workout entry and record actuals; suppress competing fixed-week rehabilitation recommendations and distinguish user-directed logging. Use existing accessibility/localisation conventions, remember safe prefs, avoid redundant setup. No separate competing dashboard or routine administration.
- Acceptance/tests: offline opening shows actionable plan if appropriate, hold or reduced recommendation with reason otherwise; direct start with remembered budget and fresh valid check-in, optional adjust; stage notification and pause/reverse visible; all completion changes update Home; restart state retained. Browser click-through phone-sized light/dark, locale checks, Home → Workout → History and durable tests. A1/A2/A4/A5/A6/A7/A11.
- Compatibility: unconfigured profiles still support ordinary openGym; old history and custom exercises preserved. Done when fresh daily path needs no manual routine selection and safety reasons remain accessible.

## T11 — Prove Personal HQ and server/phone state parity

- Outcome/problem: conversational coaching sees and changes the same authorised state as native daily use.
- Dependencies: T10.
- Reuse/context: MCP personal HQ tools, scoped routes/token tests, native sync and revisions, direct edits, history batches, approval flow and stage operations.
- Scope: complete shared today snapshot, reasons, freshness, recommendation input parity, goal/schedule editing, logs and corrections, current readiness/transition explanation. Resolve any remaining missing integration behaviour through existing tools and narrow grants. Build synthetic cross-client scenario (real API and MCP transport, native app/store with simulated offline bridge), update connector instructions. No new broad scope or live migration.
- Acceptance/tests: two-week mixed scenario with offline completion, uncertain activity, recovery, correction, authorised stage change, concurrent edit and retry; server and native converge on same occurrences/actuals and goal progress; old revision and cross-account/unauthorised writes rejected; read-only calls never commit transitions; unsynced symptoms hold locally and reconcile before advance; old Android connecting to new server preserves state and cannot bypass clinical constraints; no duplicate logs or transition; snapshot advertises unsynced uncertainty. Verify MCP discoverability, OAuth, revocation, exact write binding, stale and reset behaviour. A1–A11 synthetic coverage.
- Compatibility: existing connector clients/tools remain usable, schema changes additive or clearly migrated, current paired clients safe. Done when integrated public-interface scenario and regression suites pass, actual live connector/device acceptance remains T12.

## T12 — One coordinated release and physical acceptance

- Outcome/problem: working integrated system installed and trusted on S22 and laptop, with recoverable upgrade and correct private configuration.
- Dependencies: T11 and all preceding tickets reviewed; owner authorises release and private configuration actions separately from planning approval.
- Reuse/context: `scripts/laptop/gym`, Compose, signing lineage, Android acceptance fixture, maintenance and Personal HQ connection guides, [deployment plan](intelligent-trainer-deployment.md).
- Scope: candidate regression and builds, isolated synthetic restore/rollback rehearsal, backup and pending record protection, one laptop/MCP/Android upgrade, privately verify and configure actual programme/goals/test exclusions using authenticated owner workflow, live readback, real S22 scenarios and ordinary-week observation. No new unreviewed features or clinical inference; record blockers rather than declaring complete prematurely.
- Acceptance/tests: all A1–A13 including offline/restart, actual Health Connect where authorised, phone/server/Project sync, transition rule and notification, signed upgrade, backup restoration and rollback, safety/hold scenarios. If regression fails, open focused corrective ticket and rerun relevant gates. Capture build IDs, test output and device results with sanitised evidence.
- Compatibility: preserve data/auth/custom exercises/signature, legacy clients and recoverable prior release; ensure post-snapshot data reconciled. Done only when physical acceptance, operational recovery and everyday usefulness verified, with unknown clinical inputs or unavailable authorised data explicitly held and tracked. The owner should need only one normal software update cycle, plus any required permissions or confirmations.
