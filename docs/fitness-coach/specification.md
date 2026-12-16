# Personal HQ Fitness Coach — Specification v1.0

Status: agreed design requirements; implementation pending. 16 December 2026.

## 1. Purpose and boundaries

Create a low-maintenance, adaptive personal fitness coach using openGym as the main workout interface and Personal HQ as the conversational coach. The system must support general conditioning, sport-specific performance, foot and ankle work, strength maintenance and clinician-prescribed knee rehabilitation simultaneously. The actual exercise library, goals, doses, limits and program will be agreed conversationally after the software is built. Examples below are test fixtures, not exercise prescriptions.

Success means opening the app, completing a brief symptom check, selecting or accepting available time, starting an appropriate workout in the existing openGym interface and having completed activity inform future sessions without manual program maintenance. Target less than one minute of additional daily administration outside native workout logging; validate rather than assume this target.

## 2. Architecture and reuse policy

- Keep openGym upstream as close to unmodified as possible; pin a tested release and record the commit. Use a minimal fork only where offline functionality or UI integration requires it. Prefer pure, separately tested modules and existing extension points; do not rewrite the workout screen, sync engine, exercise library, or progression engine.
- Use existing openGym routines, programmes, custom exercises, native recording, timers, history, progression previews, health integrations, API, MCP, sync and backup features where supported. Confirm each against the pinned release, including exact exercise tracking types and activity readback. No assumption that all features work on Android or in an offline setting without tests.
- Personal HQ manages goals, conversational activity capture, program revisions, scheduling and review. Disable or leave unused openGym's optional conversational AI coach. No paid model API is required for daily planning.
- Build a pure deterministic planner that can run on the phone using locally available data. A server/adapter exposes the same rules where needed; avoid divergent planning implementations. Use existing workout launch pathways to start a generated one-off session or equivalent; verify that this preserves exercise identities, history and progression. Avoid temporary-routine clutter.
- Trial laptop hosting using the upstream deployment mechanism and a persistent data directory; no server running on the phone. Secure access, paired device authentication, backups and portability are required. Laptop offline must not stop training. Do not expose an unauthenticated service publicly. Hosting environment specifics deferred to deployment.
- Use one canonical fitness API/adapter with direct MCP as first integration option, and a private Google Drive bridge if the user's ChatGPT account cannot use custom MCP. Bridge is an integration mechanism, not a manually managed sheet. Preserve offline data freshness and idempotency. Do not promise live Voice tool calls until tested; normal chat with dictation is the fallback.

### Ownership of data

openGym owns exercise definitions, routines/programmes, completed workouts and native progression. The extension owns goal metadata, clinician-approved rules, symptom observations, activity annotations not already represented, planning preferences and planner output. Personal HQ owns life/calendar coordination and approved coaching decisions. No duplicate workout database. Extend the native sync document only if compatibility with its merge semantics is verified; otherwise use a small local-first extension store with independently versioned sync. Do not write directly into the upstream server's state files; use its authenticated API and revision handling. Derive summaries from authoritative records.

## 3. Requirements

### F1 — Exercise and goal model

Support an exercise with a single or multiple goals. A goal has a user-agreed relative priority, a minimum acceptable dose where applicable, an ideal target, a rolling assessment window and a metric appropriate to the goal. Examples of metrics: sessions, work sets, repetitions, duration, resistance, distance or performance. Avoid forcing all goals into a strength-volume measure. Define metric units, qualifying dose and what counts as a session so repeated sets cannot accidentally count as multiple sessions.

Use stable openGym exercise identifiers and add optional metadata: goal links and contribution, primary/secondary muscle or movement targets as needed, training stimulus, estimated time including rest/setup, equipment, eligibility constraints and recovery requirements. Support strength, mobility, isometric, balance, foot/ankle, conditioning, skill and plyometric stimuli without requiring all exercises to have every field. Use defaults/inheritance and optional reusable blocks to minimise programming burden. Explicitly distinguish activity load from qualifying goal training. No duplicative manual entry of upstream exercise fields.

### F2 — Protected rehabilitation and symptoms

Store clinician-approved exercises, minimum dose/frequency, restrictions, progression permissions and simple symptom-response rules as versioned prescriptions. Do not automatically override them. No automatic clearance for new impact, running, jumping or return-to-sport activity. Unapproved, unknown or expired constraints prevent the relevant automated progression; surface the reason and ask for clarification where appropriate.

Quick check-in: knee pain 0–10 and swelling relative to baseline (less/same/more, unknown allowed), timestamped. Collect before training and, where relevant, after training or next morning with minimal friction. Optional context, not a compulsory questionnaire. A conversational update may populate the same record with confirmed values. Missing/stale information is unknown, not zero or normal. No generic numeric pain threshold is prescribed by this spec.

Keep symptom handling simple: reduce affected exercise intensity using approved parameters and/or exclude affected exercises under configured rules; otherwise allow eligible unaffected work. Do not build a complex automatic exercise substitution library. If mandatory rehab cannot safely fit or is contraindicated, flag the conflict and follow the approved rescheduling/review process; never silently change the dose. Escalate concerning symptom changes to clinician review; the software is not a diagnostic tool.

### F3 — Adaptive planner

Inputs: active goals, approved prescription and exercise constraints, latest local workout/activity records, symptom observations, exercise eligibility, equipment, available time and optional calendar-derived session window. Use a provisional rolling weekly plan, not a fixed split. Generate a fresh session on request and adapt as training occurs. User can start spontaneously, shorten, extend or skip a session.

Algorithm contract:
1. Validate snapshot freshness and safety/eligibility. Exclude unapproved or contraindicated movements and respect rest/recovery constraints; conservative defaults for uncertainty.
2. Calculate goal deficits using rolling windows and applicable metrics. Bound the urgency of missed targets; do not accrue a debt that leads to excessive catch-up volume. Keep workload caps and prescribed timing separate from priority scoring.
3. Prioritise eligible prescribed work due now, then feasible minimum maintenance targets and higher-priority deficits, then discretionary ideal targets. When minimums compete for insufficient time, use agreed relative priorities, flag shortfalls, and do not exceed safe workload to force coverage. A movement contributing to several goals may earn credit for each qualifying stimulus, but its actual workload/time is counted only once.
4. Select from eligible exercise pool or blocks, preserving required dependencies/order and minimum safe doses. Account for warmup, rest, transition and setup time. Prefer coherent, low-friction sessions over maximising arbitrary numerical scores. Return remaining time and unmet priorities. Use deterministic tie-breaking. No LLM in the critical planning path.
5. Launch existing workout flow. During a session, changes in remaining time, pain, skipped items or equipment can replan remaining work only; preserve completed work and current session history. If native editing suffices, use it rather than adding a separate workout UI.
6. Provide a concise explanation of selections, omissions and constraints. Make richer reasoning available to Personal HQ. Store planned vs actual distinctly; planned work is not counted as done.

Exact weights, decay, minimums and volume caps are configuration/programming choices, not fixed medical defaults. Initial implementation can use a transparent priority/greedy algorithm with feasibility checks; sophisticated optimisation is unnecessary unless tests show a need.

### F4 — Logging and progression

Preserve native openGym logging as the in-gym interface. Reuse native reps, weights, times, unilateral tracking and progression policies when available. Prefill expected values and leverage native confirmation; only collect deviations or extra metrics if they inform a specific goal or safety rule. Never assume a planned set was completed. Support exercise-specific progression within approved limits using native progression previews and actual performance. Avoid running a competing progression engine; add only missing policies needed by the agreed program. Any optional change beyond approved bounds or change to rehab prescriptions requires appropriate approval. Progression proposals are distinct from actual logged performance.

### F5 — Activity and training coverage

Read available Android Health Connect data via existing integrations, validating whether each activity type is actually ingested and how duplicate data is avoided. Manual/voice capture for missing skateboarding, physical fieldwork, cycling, swimming, walking or other activities. Optional duration, rough effort and context; no mandatory detailed questionnaire. Do not invent precision where data are missing. Preserve timestamps, source and provenance, deduplicate imports against manual records, support corrections. Daily activity affects workload/recovery; only activity that meets agreed stimulus/dose contributes towards a particular training goal. Do not treat steps as a substitute for a prescribed strengthening dose.

### F6 — Minimal UX

Use existing Home and workout views. Add only the smallest necessary entry points: recovery check-in (or reuse native notes/fields if sufficient and structured), time selector and recommended-session/start action. Reuse native routine editing and exercise management. A one-tap launch must open the regular workout interface. Show meaningful stale/offline state and a short reason when constraints change a session. Use a minimal configuration surface or Personal HQ for advanced goal settings, not a new full dashboard. Mobile touch usability, accessibility, dark theme and reasonable performance are required. Test on the actual Android device. No parallel logging, app redesign or extra daily AI conversations.

### F7 — Personal HQ and calendar

Fitness is a domain of the existing Personal HQ; no new GPT project. Expose latest fitness snapshot, goal coverage, recent workload, symptoms, eligible plan, sync timestamp and data limitations; on-demand historical detail. Allow scoped writes for manual activity/symptoms, approved goal updates, and plan proposals using authenticated interfaces; preserve attribution and auditability. Use explicit idempotency IDs for retries. Read calendar availability through existing Personal HQ workflow; schedule within its existing approval and notification rules. Provisional plans can adapt without changing protected commitments. User may spontaneously override available time. Existing weekly review surfaces only material training gaps, progress, symptoms, conflicts and decisions; no extra mandatory review.

Try remote MCP with real read/write and voice/dictation workflow. If unavailable, privately mirror a compact, timestamped snapshot to Drive and use a separately tracked command queue for approved updates. Acknowledge successful writes only after the canonical system accepts them; show queued or rejected status, not false success. Offline Personal HQ must never imply it has unseen phone records. No public links or broad access to rehabilitation data. Never upload medical data to a third-party AI provider without user consent.

## 4. Offline, reliability and privacy

- Preserve native offline behavior; new recovery/goal/plan data must survive app restart and offline use. Record event IDs, device/source and observed timestamps; maintain pending sync status. Respect time zones and travelling dates.
- Test laptop sleep, network failures, sync retry, concurrent changes and restarts. Do not silently overwrite logs; represent corrections explicitly or merge using verified upstream semantics. Protect completed training against stale program edits. Conflicting clinical constraints require review, not last-write-wins automatic progression.
- Keep credentials out of source, logs and exports. Use authenticated HTTPS or private network access as appropriate, least-privilege integration credentials, local data protection and private backups. Ensure data export and restore are possible without proprietary services. Test backup restore, including custom metadata. Provide laptop startup/restart and migration instructions. No mandatory recurring costs; report any optional cost before enabling.
- Track upstream version and isolate patches. Check licence obligations for any distributed fork. Test upgrades and rollback using a backup; do not deploy untested upstream changes. A future upstream storage/schema change must be considered in adapter design, not pre-implemented.

## 5. Implementation phases and acceptance gates

| Phase | Deliverable | Acceptance gate |
|---|---|---|
| 1 | Pin upstream, deploy and pair phone, inspect native capabilities | Stock app records a workout offline, survives restart, syncs after laptop returns, restores a backup; document native activity/progression/API capabilities and gaps. |
| 2 | Minimal goal metadata and symptom recording | Single/multi-goal exercise, pain/swelling/unknown persisted offline; no duplicate native fields; sync tests pass. |
| 3 | Local planner and small UI entry points | Generate, launch and complete 15/30/45/60-minute test sessions using regular workout screen; enforce restrictions, preserve logged work, handle symptom/time changes and infeasible rehab safely. |
| 4 | Activity integration and coverage | Import supported activities, deduplicate retries, capture missing activity quickly, distinguish conditioning/workload from qualifying strength/rehab targets. |
| 5 | Personal HQ integration and calendar | Real read/write round-trip or documented private bridge; stale-state visibility, approval and queued-write semantics tested; calendar conflicts respected; weekly review consumes snapshot. |
| 6 | End-to-end, usability, security and maintenance | Full offline/reconnect scenario; conflicting edits, restore/migration, regression tests for existing openGym; measure daily overhead; verify no required paid services. |
| 7 | Conversational program setup | User agrees goal priorities, selects exercises, defines minimum/ideal targets, confirms physio constraints and progression; run actual program only after required approvals. |

Representative tests: (a) upper-body maintenance remains visible despite higher sport priorities; (b) missed week increases priority but never forces excess catch-up; (c) one exercise credits multiple applicable goals without duplicating time/load; (d) cycling does not automatically satisfy calf-strength targets; (e) increased swelling invokes the configured clinical response and does not unlock unapproved impact; (f) missing check-in is unknown; (g) a 45-minute session cut to 15 minutes preserves completed sets and replans; (h) no safe session fits, so system explicitly reports the constraint; (i) phone logs offline, laptop later syncs, Personal HQ sees current data without duplicates; (j) stale remote write cannot erase a completed workout; (k) no AI/internet connection is required for local planning; (l) native workout UX and history remain intact.

## 6. Out of scope and unresolved implementation choices

Out of scope: actual exercise prescriptions before phase 7, diagnosis, automatic medical clearance, a new logging interface, a custom general-purpose task/calendar manager, nutrition, social features, bespoke wearable firmware, comprehensive exercise substitution engine, advanced optimisation or a second AI coach.

Unresolved by design: exact pinned version/commit; laptop OS and deployment environment; direct MCP entitlement and voice tool availability; verified upstream extension/sync hooks and Health Connect readback; final storage integration, hosting access method and backup destination; exact goal weights/metrics and clinician instructions. Resolve through code audit, deployment tests and phase 7 conversation rather than another broad design grill. Proposed greedy planner, explicit metadata ownership and bridge queue are implementation defaults, subject to simpler equivalent upstream mechanisms. No software has been built or deployed by this specification.

## 7. Upstream references

- Repository and release notes: https://github.com/DuarteSantos8/openGym and https://github.com/DuarteSantos8/openGym/releases
- Architecture: https://github.com/DuarteSantos8/openGym/blob/main/docs/ARCHITECTURE.md
- MCP: https://github.com/DuarteSantos8/openGym/blob/main/mcp/README.md
- API: https://github.com/DuarteSantos8/openGym/blob/main/api/openapi.yaml
- Existing one-off workout/coaching integration: https://github.com/DuarteSantos8/openGym/blob/main/docs/AI_COACH.md
- Import/backup details: https://github.com/DuarteSantos8/openGym/blob/main/docs/DATA_IMPORTS.md

Documentation reviewed 16 December 2026; capabilities must be verified on the pinned release before implementation.
