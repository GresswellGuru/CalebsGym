# Development handoff

The [original v1.0](specification.md) is stored unchanged. See the [traceability](reuse-and-gaps.md), [source audit](upstream-audit.md), [architecture](architecture.md), [implementation plan](implementation-plan.md), and [setup](tooling.md).

The first slice launched and logged a validated synthetic workout. The second slice stores goal minimums and ideals, exercise approvals, and recovery check-ins in the native profile. The coached launch reads only persisted inputs. The real store and simulated Capacitor filesystem restore both coaching data and a completed workout while networking is disabled. Authenticated API tests verify stale revision rejection and event retention across retry and legacy omission.

Use normal profile updates to append events. Competing clinical revisions block coached launch until their heads are explicitly reviewed. An uncertain symptom rule leaves its affected exercise out, while configured reductions rebuild with progression off and check all realized rows. The first two slices use straight rep prescriptions and session-count goals. The third slice brings check-in, time presets and custom duration, preview and guarded native launch to Home. It remembers only the duration preference on the device. The fresh-check-in path is three button taps from Home using remembered time, or four with a different preset. A new check-in adds two field selections. New coaching copy is currently English. Richer goal metrics, scheduled rehabilitation dose and policy-aware mid-session changes remain open.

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

Next add protected changes to the uncompleted portion of an adaptive workout. Reuse native workout controls, validate all replacement rows and preserve completed work in the same session. Extend tracking coverage in subsequent slices.

Persistence slice verification on Node 26 passed 398 focused frontend tests, 29 focused API tests, the frontend type check and production build. The full upstream suites were last run during onboarding.

Home slice verification passed 354 focused frontend tests, a 26-test rerun after adding the prescription review disclosure, the type check, source-string audit and production build. Chromium renders used a 430-pixel viewport and synthetic data. The offline workflow test disables fetch. Physical device and laptop acceptance remains deferred.
