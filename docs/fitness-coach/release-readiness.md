# Fitness Coach release-readiness review

Reviewed the CalebsGym fork starting at `5c6de82355309bcb766bc5023c74f76403e4a7ad` against [specification v1.0](specification.md). Tests and review fixtures use synthetic records.

## Decision

**Go for synthetic Android sideload acceptance testing.** The debug-signed APK verifies, and the native sideload tests pass. Keep real prescriptions and health data out of the trial. Production deployment remains on hold until the physical, upgrade, restore and container gates are complete.

## Requirements coverage

| Requirement | Evidence and pending acceptance |
| --- | --- |
| F1–F4 goals, restrictions, planning and execution | Home and MCP use the same deterministic planner. Native recording and progression feed rolling minimum and ideal targets. Planner, adaptation and Home tests cover time feasibility, completed versus planned rows, symptom and equipment changes, timed and unilateral tracking, assisted reps and dose timing/dependencies. Clinical event conflicts and stale previews block coached work. Stock workouts remain under the user's direct control. |
| F4 measurements and progression | Native completed rows preserve reported jump height and range of motion. Missing fields stay absent, and measured progression requires the configured threshold. Explicitly reported historical sets avoid automatic progression. |
| F5 activity and workload | Source identity and timed reconciliation support retry and eligible activity credit. Date-only links require a known match. Unknown durations stay nullable and recent uncertainty can hold progression. Aggregate undated reports stay outside dated workload and goal credit. Platform import behavior requires Health Connect acceptance. |
| F6 native UX and offline storage | Home previews protected proposals, and the native Workout view handles logging and remaining-work adaptation. Simulated native filesystem tests cover offline restart for active workouts and activity records. Server/client sync tests cover stale revisions and competing clinical records. A physical device must demonstrate local storage, restart, reconnect and touch ergonomics. |
| F7 connector and approvals | SDK and HTTP tests exercise scoped discovery, OAuth, owner review, stale approvals, idempotent writes and historical batches. Personal HQ remains the existing ChatGPT Project. Calendar time is supplied as a request budget. Live ChatGPT, Project and calendar orchestration remain acceptance items. |
| §4 reliability and privacy | The existing revision, reset and sync mechanisms carry coaching events and actuals. The historical API test crosses two weekly schedules and two goal revisions, records missed windows, applies targeted corrections and retries concurrently. A Chromium and real-API scenario crossed two goal and prescription versions, logged missed windows and a correction, then completed a native workout with the API disconnected. The browser restored the workout after reload and the server received one copy after reconnect, preserving both historical workouts and the correction. Native upgrade, restore and interrupted laptop-to-phone sync remain open. |

## Findings and fixes

| Severity | Finding | Resolution |
| --- | --- | --- |
| Critical advisory | The production npm audit reported cross-spawn advisories in MCP and the API's optional dependency tree. Package severity does not establish application exploitability. | Updated cross-spawn to 7.1.2 in both lockfiles. The default API uses the optional-dependency-free installation. |
| Critical development advisory | Vite flagged network-exposed development servers in the frontend and MCP test dependency trees. | Updated both lockfiles to Vite 8.4.4 through compatible resolution. Compatible updates also addressed other development advisories in both packages. |
| High advisory | The frontend production lockfile contained React Router 7.18.4 with two high advisories. | Updated react-router and react-router-dom to 7.18.8. |
| Moderate advisory | Hono advisories affected the MCP dependency tree and the API's optional tree. | Updated Hono to 4.13.27. Repeat production resolution audit reported zero findings in all three packages. |
| Medium | Targeted historical corrections could add a different tracking mode to an existing reported set. A contradictory row could then influence rolling duration, distance or rep coverage. | Validate corrections against the recorded entry mode and require a duration for cardio speed and distance. The HTTP regression first observed a successful mixed-mode write, then verified rejection of the entire batch and successful same-mode and measurement corrections. |
| Low | The generated API website omitted current Personal HQ operations and grants. | Regenerated it from `api/openapi.yaml`. |

## Security and data integrity

- The HTTP token routes derive user ownership from the credential and load that user's profile. Owner review uses the signed-in session. Tests exercise isolation, revocation, session invalidation, OAuth registration, PKCE and rotation, and standalone Workouts logging. Effective mixed Personal HQ grants downgrade legacy writes. Logging and correcting history use separate grants.
- The signed proposal and approval bind the owner, connector row, change, revision, write ID, reset epoch and expiry. An apply retry can return an existing receipt after expiry, without performing another write. A fresh apply requires a valid unexpired approval. The HTTP expiry test drives the API clock to the exact expiry and verifies the profile revision and target are unchanged. Forged, cross-account and stale approvals also have synthetic integration evidence.
- The mutation phase uses an exact revision and write ID and commits the record and receipt in one profile write. The history regression checks all-or-nothing failure, correction authorisation, concurrent retry and dated historical prescription attribution. Single-process commit behavior is the deployment assumption. Multi-process writes to a shared data directory remain unverified.
- The full frontend dependency audit still reports high severity for Happy DOM and moderate severity for glob and minimatch. Happy DOM is used by the test harness with trusted fixtures. Its available fix requires a major upgrade. The remaining glob findings are in the development tool chain. The full API and MCP audits return zero known advisories.
- Token routes have per-token budgets, a global request-body bound and narrower limits for ranges, rows and batches. Historical reads and rehab expansion still scale with the accumulated profile and event history. Avoid treating the current limits as a load test. Monitor large profiles before expanding connector access.
- Stored workout names, activity notes, goal descriptions and exercise labels are untrusted text. Personal HQ should use them as records and derive write authority from the user's current request and the connector's grants. Server-side approval protects program changes. Routine logs and targeted corrections retain the direct-write behavior of the grant, so a connector that follows instructions embedded in text can still perform an unwanted permitted write.
- Historical rehab reports attest status without fabricating timings, measurements or workload. Date-only reports qualify only day-based history and goal logic. Current eligibility continues to use current prescription and recovery evidence. Historical windows resolve against the prescription and goal version at the time. MCP reads describe the last sync and can omit work recorded on another device. Local planning uses the last known prescription until it syncs or the prescription expires.
- The scoped workflow protects clinical planning and adaptation. Native owner-driven workouts and standalone Workouts logging retain their existing authority to record actual training. An untrusted integration must use the narrow Personal HQ grants. Restore, cross-client downgrade behavior and secret-free operational logging still require deployment acceptance.

## Architecture

Home, mid-session adaptation and MCP share the deterministic planner. OpenGym still owns workout rows, equipment, progression and sync. The rehabilitation helpers, event graph and measurement validation are shared across the frontend and connector paths. Personal HQ retains its separate scope and approval adapter around native profile writes. The major upstream touchpoints are the session builder, Workout, activity import, sync and token checks. Graphify located these paths in a 25,362-node graph. Source review was used for the calls and invariants, including Android files the AST extraction only partially covered. The correction fix stays at the existing history write interface so all API and MCP callers share the validation.

## Accepted scope limits for a synthetic trial

| Gap | Practical consequence |
| --- | --- |
| Timed or per-limb assisted prescription | The planner excludes unsupported assistance/tracking combinations. Use assisted rep rows only in the synthetic coached trial. A real program requiring timed or unilateral assistance needs implementation and acceptance before activation. |
| Per-limb jump height and range of motion | Capture of these additional metrics is available on plain rows. The software cannot drive a side-specific measurement goal or measured progression threshold. Use a separately recorded clinician assessment if a clinician requires side-specific comparisons during a trial. |
| Dedicated metric visualisation | Measurements and rolling best/goal values are available through training records and goal outputs. There is no dedicated time-series chart for these measures. |
| Substantial historical correction | The connector accepts targeted changes and activity links. Deletion, tracking-mode changes, and significant rewrites remain a signed-in native operation. The connector leaves ambiguous matches, historical version gaps and conflicting reported rehabilitation statuses for manual review. |
| Live Personal HQ and calendar | The synthetic transport verifies the contract. ChatGPT account eligibility, Project tools, consent, dictation and the private fallback remain outside this review. |

## Verification

| Check | Result |
| --- | --- |
| Frontend, full suite | 11,965 passed and two failed across 1,029 files. Both failures are in the missed/moved planned-day cases of `StreakCalendar.test.jsx`. The same two assertions failed in focused runs on the reviewed branch and the pinned upstream revision `1160bc003` using the same toolchain and clock. The test selects cells by day-of-month text and depends on the current date. Calendar source and fixtures were left in place. |
| MCP, final lockfile | 219 passed across 13 files. Streamable HTTP and OAuth exercised the real API on loopback. A default-timeout run under concurrent load timed out in the Personal HQ end-to-end test. The complete suite passed with one worker and a 15-second test timeout. |
| API, full suite | 1,181 passed on Node 26.15.0 with one test-file worker and real loopback listeners. The first sandboxed attempts could not bind loopback. A preliminary run also hit a timing-sensitive state-read-cost assertion under concurrent load. That assertion and the full suite passed in the serial run. |
| Scoped-token API suite | 8 passed, including exact approval expiry, two-week history, atomic rejection and concurrent retries. |
| Frontend builds and types | TypeScript passed. Production web and mobile builds, Capacitor sync and the mobile bundle check passed with the final lockfile. |
| Chromium smoke, final production assets | Passed adaptive preview, native launch and applied adaptation with API requests blocked at 360 px in light theme and 430 px in dark theme. Both layouts fit the viewport. The separate two-week scenario with a real API passed browser reload and reconnect. |
| Static and generated checks | Locale parity, native localization coverage, production seasonal-clock exclusion, Garmin source check, fatigue probes, API and MCP plain-Node import checks, generated API and coach assets, catalogue validation and media/hash checks passed. The report-only source-string audit retains English fallback entries. The routines site built and its 41 loopback tests passed. |
| Secret and dependency checks | Gitleaks reported zero findings in the 15 fork commits before the review and in the staged review diff. Production npm audits reported zero advisories in all three applications. See the residual frontend development findings above. |
| Native Android | Sideload debug assembled and its 153 JVM tests passed. Play debug Java compiled. The APK signature verifies and the package ID is `ch.duartesantos.opengym.test`. F-Droid release, Offline debug and Wear verification did not complete because the workspace approached its storage limit. The APK was rebuilt and its signature reverified with the final lockfiles. SHA-256 is `88b810202202da1421717df6ce4cae37e7dfb40294907de68586179e261490f1`. |
| Production images | The default API, optional Coach API, web and MCP Docker targets reached Alpine setup, then received HTTP 403 on the Alpine package indexes. The environment has an enforced allowlist that excludes the Alpine index hostname. Container boot and proxy smoke checks could not execute. |

## Physical and deployment gates

The owner subsequently installed the APK and provisionally accepted the core flow. Health Connect connectivity and daily reads are confirmed on the phone. Real sporting imports are deferred pending suitable records. Use the [laptop acceptance checklist](laptop-quick-start.md#physical-laptop-acceptance) for the remaining hosting and recovery gates.

Use the [phone-only Android checklist](android-acceptance.md) and its synthetic backup to run the local checks before pairing.

- Build an installable Android artifact and verify native upgrade from existing records, offline launch, airplane-mode recording, force-stop and reopen, and retry after laptop sleep. Check both sides for duplicate records and verify a concurrent clinical conflict is visible.
- Pair to a private laptop instance using upstream authentication. Check access scope, expiry and revocation, signed approval round-trips, backups, restore, rollback and handling of an interrupted write.
- Exercise Health Connect permissions, sport mapping, local time and duplicate reconciliation with synthetic manual records. Check denied and revoked permissions.
- Verify supported 15-, 30-, 45- and 60-minute sessions on device in light and dark themes, keyboard and touch usability, accessibility, and the one-minute overhead objective.
- Keep live ChatGPT connectivity, hosting/backup configuration and actual program activation in their separate acceptance phases.
