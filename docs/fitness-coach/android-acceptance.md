# Galaxy S22 sideload acceptance

Use the synthetic backup and simulated entries throughout. Every value, exercise and restriction in this guide is test data. Enter the values on the phone while seated. No exercise, equipment, laptop, account or server is needed.

## Production upgrade acceptance (after release approval)

The owner authorised a separate permanent CalebsGym package `com.calebsgym.app`; retain the previous openGym production package `ch.duartesantos.opengym`. The synthetic test package below remains useful for destructive safety cases. Verify the signed APK metadata and checksum before installing. Use the existing account and native pairing to restore synced history, routines, custom exercises and clinician state. Existing old-app Health Connect grants remain intact; the new package needs its own optional grants. Verify source identities and avoid exporting historical records twice. Do not import the synthetic backup into production or clear installed app data. See the [one-time phone transition](intelligent-trainer-deployment.md#one-time-phone-transition).

- On configured Home confirm the **Daily trainer** card and prominent **Adaptive workout** entry, today's stage/due work, recommended start and visible reasons for holds.
- Use **Review recovery** or **Adaptive workout** to record pain and swelling, including unknown values. Verify that the recommendation reflects fresh recovery and clinician restrictions.
- Set available time (including a short budget) and unavailable equipment before launch. In Workout, open **Adapt remaining workout**, change remaining time/equipment and verify already recorded rows are retained. Confirm prohibited alternatives remain excluded.
- Finish the actual workout; when relevant return to **Home → Review recovery** and record genuine post-workout symptoms. Check that the observation persists, appears in synced recovery state and affects subsequent eligible work. Severe or uncertain symptoms must hold affected work according to the configured rules.
- Verify the existing permanent MCP connector can read today's summary and use authorised tools after the laptop update; repeat offline/restart and reconciliation checks without duplicate records. Follow the physical gates in the [release plan](intelligent-trainer-deployment.md#6-physical-galaxy-s22-and-live-personal-hq-acceptance).

## Install and initialise

1. Download the compact acceptance APK and [synthetic JSON backup](android-acceptance-backup.json) from the acceptance handoff to **Downloads**. Keep both files available before turning on airplane mode. If you already have a trusted checksum tool, compare the APK's SHA-256 with the handoff. Android verifies its package signature during installation.
2. Open **My Files → Downloads** and tap the APK. If prompted, open **Settings** from the installer and enable **Allow from this source** for **My Files** (or for your browser if you opened the file there). Return to the installer and choose **Install**. On Samsung, **Settings → Security and privacy → Auto Blocker** can prevent sideloading. If it blocks this APK and you permit the temporary change, switch it off for installation and restore it afterward. Leave organisation-managed restrictions in place and report the message. Revoke **Allow from this source** after installation.
3. Open **openGym Test** in airplane mode with Wi-Fi off. Choose **Use on this device** and skip optional permissions and introductory prompts. A blank profile starts with the stock Home screen.
4. In **openGym Test**, open **Settings → Data & backup → Import backup**, choose the downloaded JSON, then confirm **Import**. This replaces data in the current test profile. If **openGym Test** already contains anything you want to keep, export its backup and stop before replacing it. Leave the regular **openGym** install alone.
5. Return to **Home → Adaptive workout**. Confirm the form starts with an unknown check-in. This one import supplies the planner inputs. Use the normal **Start** and **History** screens for recording and corrections.

The package `ch.duartesantos.opengym.test` has separate app storage from regular openGym (`ch.duartesantos.opengym`) and openGym Offline (`ch.duartesantos.opengym.offline`). If Android offers **Update**, it found an existing copy of the *test* package. A compatible update keeps that package's data. Android rejects a different signing certificate or a disallowed version downgrade. If this happens, capture the message and leave installed apps and their data in place. A separate signed build or a verified export and restore can be arranged for an older test copy.

## Verified APK

| Item | Value |
| --- | --- |
| Phone download | `openGym-Test-b8600e4b5-acceptance.apk` (83,251,747 bytes) |
| Full catalogue build | `openGym-Test-b8600e4b5.apk` (248,607,831 bytes) |
| Application source | `GresswellGuru/CalebsGym` on `personal-hq/fitness-coach-kickoff` at `b8600e4b5aeb58856b31944d5f8576f8f0dfead5` |
| Variant and Android version | `sideloadDebug`, app 1.4.7 (20059), minimum API 24 (Android 7), target API 36 (Android 16) |
| Native architectures included | `arm64-v8a` (Galaxy S22), `armeabi-v7a`, `x86`, `x86_64` |
| Phone APK SHA-256 | `56835cbdb9d0813769ce766f4561fca11bfbf1b729d50855407c64b9158b087a` |
| Full APK SHA-256 | `f89e3e65a946ea397b50e524bb50391227e5c0a9ec4209e921e983f9c7d509b4` |
| Signing | One Android Debug certificate, RSA 2048, APK Signature Scheme v2, verified with `apksigner` |
| Signing certificate SHA-256 | `e801782c0be8d78850e48d4c97d2c7df81ec6a93e5f847c308ed78fa7d30323e` |
| Synthetic backup SHA-256 | `0e5857121099599adfcce52ee0c06e908d9985ce05ee7c8312c4b5b2b873b91c` |

Both APKs use the verified source revision and the same Cloud debug key. The phone download fits the private transfer limit by packaging all catalogue stills and only the bench-press and assisted-dip animations. Every retained APK entry is byte-identical to the full build. Other catalogue clips are unavailable offline in the phone download. For full offline media coverage use the full catalogue build retained in the Cloud workspace. The earlier review build may have a different signer. The APKs are stored separately from Git. To reproduce the full build, install the locked frontend dependencies with `npm ci` in `frontend`, run `npm run build:mobile`, then run `./gradlew :app:assembleSideloadDebug :app:testSideloadDebugUnitTest` from `frontend/android` using JDK 21 and Android SDK 36. Keep the same signing key for in-place upgrades of this test installation.

Cloud checks passed for mobile build and Capacitor sync, APK signature, ZIP integrity and alignment, all 153 Android JVM tests, frontend types and 61 focused frontend tests. The backup was read through the normal backup parser, imported into the real profile store and used to preview and launch through Home with network calls blocked. Physical installation and acceptance remain open.

## Synthetic program

The trial uses seven-day rolling goals and a daily synthetic knee dose with windows opening at 00:00 UTC. Each window lasts 24 hours. A session close to the rollover may defer the dose because it cannot finish in that window. A historical missed window can also be shown on first import. The fixture expires at 00:00 UTC on 1 January 2030. The recovery observation goes stale after eight hours.

| Case | Fixture and expected behavior |
| --- | --- |
| Protected rehabilitation | Two six-rep knee-extension rows, zero external load, and no automatic progression. The rolling goal is one qualifying session minimum and two ideal. Swelling **More** excludes that exercise even with low pain. It may show a deferred or partial dose. |
| Strength and assistance | Barbell bench press has a 40 kg cap. Assisted chest dip plans 40 kg of counterweight assistance; the permitted range is 20–60 kg. Each has a goal of one minimum and two ideal sessions. |
| Foot/ankle | Synthetic calf raise has an 8-rep minimum and 24-rep ideal; pain 4 or higher excludes it. |
| Mobility and plyometrics | Synthetic ankle mobility hold uses 20 seconds and can record range of motion. Its goal is 20 seconds minimum and 60 ideal. Synthetic hop can record jump height, with a 20 cm ideal. Swelling **More** excludes it. The separately listed **Synthetic unapproved jump** never appears in a coached preview or replacement. |
| Recreational activity and recovery | One minimum and two ideal qualifying rides. A manually logged ride of at least 30 minutes at moderate effort can credit this goal. It cannot credit the strength, calf or knee goals. An undosed physical-work report can still pause progression. |

Goal credit derives from recorded actuals. Previews and unchecked rows earn no credit. The Home preview provides prioritisation and activity-credit cues. Full numerical coverage is available through the connected Personal HQ summary.

## Offline checklist

Run P0 first with airplane mode on and Wi-Fi off. Mark each row Pass, Fail or Blocked, and include the reason for any blocked item.

| Priority | Phone action | Expected result |
| --- | --- | --- |
| P0 | Install, choose local mode and import as above. Compare app labels if you have regular openGym installed. | **openGym Test** starts offline, Home loads and **Adaptive workout** appears after import. The regular app still opens separately. |
| P0 | On Home select **Adaptive workout**. Enter pain **2**, swelling **Same**. Generate at **15 min** and **60 min** without starting. | The estimate fits each budget. The 60-minute preview can fit the approved exercises. Due rehab has priority. No unapproved jump appears. Check touch targets, scroll to the launch button, and time the extra steps from Home to native workout. Target under one minute. |
| P0 | Start the 60-minute preview. Try changing an unchecked knee row to seven reps, then tick one approved six-rep row and leave its other row unchecked. Open Android **Settings → Apps → openGym Test → Force stop**, then reopen in airplane mode and resume. | The seven-rep edit is blocked. The same native workout opens with the first row checked and the remaining work intact. |
| P0 | In **Workout options → Adapt remaining workout**, set **15** minutes, use **Update check-in** with pain **5**, swelling **More**, then **Review changes → Apply changes**. | The checked row survives. Ineligible remaining knee, calf and hop work is excluded or paused. The knee dose shows a shortfall if only one row was completed. Only eligible remaining work fits the new budget. Finish and reopen after another force stop. Confirm one History workout with the recorded actuals and a saved check-in. |
| P0 | From Home regenerate with pain **2** and swelling **More** to isolate the swelling response. Then try pain **5** and **Same** to isolate the calf response. Try **Unknown** when an affected rule needs that value. | More swelling independently removes knee and hop. Pain 5 removes calf. Uncertain affected work stays excluded. A previously unfinished dose can still be deferred after symptoms improve. An unapproved jump remains absent throughout. |
| P1 | Before starting another session, compare **30**, **45** and **Custom → 1 min**. From a 60-minute low-symptom preview, try an in-session edit below the assisted minimum. | Presets fit, the custom budget does not force an infeasible dose, and an out-of-bounds coached prescription edit is blocked. |
| P1 | In an eligible session, log a simulated loaded set, assisted reps, a timed mobility row and (if present) a hop. Enter synthetic range of motion and jump height where offered. Finish and reopen History. | Actuals and measurement fields persist. The assisted value means counterweight. An unchecked row remains incomplete. A completed set changes the next preview only if it qualifies toward a goal. |
| P1 | **Start → Log an activity**. Pick cycling, 30 minutes, **Moderate** with yesterday's date under **Activity details (optional)**. Generate again. Open the activity from the calendar/history and edit it to 20 minutes. Generate again. | There is one dated record. The first duration shows the activity-credit cue. The corrected value is below the qualifying dose. No strength or rehab credit appears from the ride. Try **Physical work** with duration blank to exercise recovery without fabricated minutes. |
| P1 | For a synthetic past workout, finish a separate freestyle workout with one fictional set. Open it from **History** and use **Change date & time** to set yesterday, then **Edit workout** to correct a recorded value. Reopen History and check the saved record. | The same workout shows the corrected date/value without a duplicate. The offline phone supports manual activity logging and native workout history edits. The scoped Personal HQ historical batch is a separate connected test. |
| P1 | **Settings → Look & Home → Theme**. Switch between Light and Dark. Repeat Home preview and open an active workout or activity sheet. | Text, status, sets and buttons remain readable. The keyboard and scrolling leave actions reachable. |

### Health Connect on the phone

This is a local Android integration. In **Settings → Integrations → Health Connect**, use **Runs, rides and matches from other apps** to check the permission prompt. Deny access first, confirm that training still works, then revoke any permissions you granted in Android Health Connect settings. Keep **Write to Health Connect**, weigh-ins, body composition and vitals off.

Run the import check only if the phone already has a way to populate an isolated Health Connect store with synthetic records. Use a synthetic outdoor ride or swim from another source, allow exercise read access, reopen the app and check the activity's local date, type, duration and source. Reopen again and look for one activity. If a manually logged copy has no start time, confirm a suggested match explicitly. Record the observed sport mapping and verify behavior after revoking permissions. If the available store has real exercise data, or there is no synthetic provider, mark import **Blocked** and leave read access denied. No extra app or equipment is required for P0.

## Backend and live Personal HQ acceptance

Leave these unchecked until the private test setup is available. Use synthetic data there too.

- Pair to the private laptop with upstream authentication. Exercise laptop sleep and reconnect after offline logging. Confirm one copy of each workout and activity in both places. Check stale edits, concurrent prescription conflicts, backup restore and upgrade using the same test signing key.
- With the authenticated connector, compare the rolling summary before and after phone sync. Test historical activity and workout batches, same-mode corrections, date-only matching, window-specific rehab reports, rejected stale changes and duplicate-safe retry. Test the signed goal approval and revocation workflow.
- In eligible ChatGPT settings, exercise discovery, consent, read/write, stale-profile visibility, dictation and calendar time budgets inside the existing Personal HQ Project. Use the [private test plan](personal-hq.md). No live connectivity is implied by a passing offline checklist.

## Report from the phone

Reply in the acceptance chat with the APK filename or revision, Android and One UI versions from **Settings → About phone → Software information**, checklist row, local date/time and time zone, airplane mode and Wi-Fi state, and whether this was a fresh install or an update. List the exact taps and synthetic inputs, expected versus actual result, and whether it repeated after reopening. For install errors, include the exact installer message and whether it offered **Install** or **Update**.

Take a screenshot with **Side key + Volume down**. For a sequence, use **Screen recorder** from Quick Settings with audio off. Share only the test app or installer, and crop notifications or account details. If needed to reproduce a data issue, share **Settings → Data & backup → Export backup (JSON)** from the synthetic-only test profile in the same private chat. Avoid full device bug reports and leave the failing state intact until it is captured.
