# Intelligent personal trainer — product specification

Status: approved by the owner on 20 December 2026, with the refinements recorded below. Governs future implementation priorities in the original v1 specification. See [audit](intelligent-trainer-audit.md), [tickets](intelligent-trainer-tickets.md) and [acceptance](intelligent-trainer-deployment.md).

## Problem statement

The installed app has a capable deterministic planner, native logging and conversational integration, but daily training still requires manual interpretation of routines and clinical scheduling. Clinical calendar state, qualifying evidence and stage transitions are disconnected. The owner needs trustworthy daily recommendations with minimal administration, including when disconnected from the laptop.

## Solution

Use the existing profile, native logging, planner and scoped Personal HQ interfaces as a single coaching system. Home immediately displays the day's due work and useful recommendation. The user can start, adjust or defer work, record actuals and briefly check in. A versioned programme determines the active rehabilitation stage, recurrence and transition criteria. Where clinician instructions explicitly authorise conditional advancement, the system evaluates those criteria and automatically transitions only when all are satisfied, explaining the decision and offering pause or reversal. Other clinical changes require explicit approval. Personal HQ uses the same deterministic decisions and authoritative synced records.

## User stories

1. As a trainee, I want today's recommendation visible at launch, so that I can start without choosing routines.
2. As a trainee, I want prescribed work prioritised, so that rehabilitation receives appropriate attention.
3. As a trainee, I want to see the active stage and its due blocks, so that I can understand today's work.
4. As a trainee, I want alternate days and cycling schedules to remain correct across weeks, so that I need not calculate recurrence.
5. As a trainee, I want time and equipment adjustments before launch, so that travelling and busy days remain manageable.
6. As a trainee, I want reduced or interrupted sessions recorded accurately, so that completed work survives adaptation.
7. As a trainee, I want missed and deferred doses identified, so that missed days do not create catch-up overload.
8. As a trainee, I want unknown prescriptions visibly held, so that the system never invents a dose.
9. As a trainee, I want brief recovery check-ins, so that symptoms influence future work.
10. As a trainee, I want stage readiness explained, so that I can understand the evidence and blockers.
11. As a trainee, I want a clinician-authorised conditional transition to occur automatically when its documented criteria are satisfied, so that routine advancement needs no administration.
12. As a trainee, I want uncertain recovery, flare or incomplete evidence to hold a transition, so that elapsed time alone cannot advance a programme.
13. As a trainee, I want a transition notification with reasons and pause/reverse controls, so that I retain oversight.
14. As a trainee, I want changes exceeding existing clinician authorisation to require explicit approval, so that medical clearance is never inferred.
15. As a trainee, I want revised instructions and a manual hold to take effect safely, so that changes preserve prior history.
16. As a trainee, I want concurrent goals with priorities, so that the system balances rehabilitation, skill, conditioning, mobility and strength as appropriate.
17. As a trainee, I want qualitative goals linked to suitable opportunities, so that I need not invent numerical goals.
18. As a trainee, I want actual reps, load, holds, distance, duration, range, height and unilateral observations recorded distinctly from targets, so that progress means something.
19. As a trainee, I want appropriate progression within approved limits, so that training can improve without manual calculation.
20. As a trainee, I want qualitative movement/recovery observations and unmeasured activity retained, so that uncertainty is represented faithfully.
21. As a trainee, I want erroneous or synthetic records excluded and corrected, so that they cannot affect planning or progress.
22. As a trainee, I want walking, cycling, skating, hiking and other sports considered, so that gym sessions complement my actual life.
23. As a trainee, I want optional Health Connect imports reconciled with reports, so that the same activity counts once.
24. As a Personal HQ user, I want a shared daily snapshot, so that conversational advice matches the phone.
25. As a Personal HQ user, I want to report activities and symptoms in natural language, so that logging is low effort.
26. As a Personal HQ user, I want uncertain historical reports and safe corrections supported, so that I can record what I know without guessing.
27. As a Personal HQ user, I want to request a deterministic recommendation with current time and equipment, so that the coach can accommodate constraints.
28. As a Personal HQ user, I want authorised goals and schedules updated, so that changes appear on Android.
29. As a Personal HQ user, I want to see review evidence and manage authorised clinical changes, so that decisions remain auditable.
30. As a trainee, I want offline launch, recording and restart, so that laptop availability does not dictate exercise.
31. As a trainee, I want reliable reconciliation after reconnect, so that records and decisions survive concurrent changes without duplication.
32. As an owner, I want scoped authenticated writes, so that integrations cannot change unrelated data.
33. As an owner, I want one compatible upgrade and verified restoration, so that existing records, pairing and custom exercises remain usable.
34. As a trainee, I want the installed Galaxy S22 experience verified end to end, so that I can trust it in everyday use.

## Domain model and implementation decisions

| Term | Meaning and invariant |
|---|---|
| Goal | A personal desired outcome with priority, optional measurable target or qualitative assessment and explicitly linked opportunities. Multiple goals may share actual work. |
| Clinical restriction | Versioned clinician constraint on permissible work, including progression, symptom responses and clearance requirements. Takes precedence over personal goals and recommendations. |
| Programme revision | Confirmed or partially unconfirmed clinician instructions with effective date, provenance and preserved ancestry. Includes stages, dose rules, authorised recurrence and transition rules. Unknown elements are explicit. |
| Stage | A defined phase within a programme revision, with effective activation, eligible blocks and transition policy. At most one effective active stage per programme; conflict holds affected work. |
| Dose / block | Confirmed exercise variant and prescription (reps, load, holds, durations, side, rows, bounds) grouped into work sharing recurrence. Unknown fields essential to safe execution hold that dose. |
| Occurrence | A dated obligation identified by programme revision, stage activation, block and local calendar date or legacy elapsed window. A fixed anchor controls each alternate-day block independently. |
| Prescription target | Planned dose and hard constraints. Retained independently of actual measurements. |
| Actual | Native completed working row or activity with source, units, timestamp/date precision, provenance and eligibility. An occurrence link records what prescription it was performed under. |
| Report | Attested completion, participation or qualitative observation with explicit uncertainty; credits only applicable authorised evidence rules. No fake measured rows. |
| Completion | Due, completed, partial, missed, deferred or held occurrence state derived from actuals and applicable reports. Misses expire without accumulating doses. |
| Recovery observation | Dated symptom/tolerance report including unknowns. Freshness and adequacy follow the confirmed rule. |
| Transition rule | Explicit clinician-authorised from/to stage, evidence period, completion and recovery criteria and conditions. Missing or ambiguous authority blocks automatic advancement. |
| Stage transition | Auditable revisioned event with effective date, evidence references, reason, actor/policy, prior and next stage, and stable identity. Reversal is a subsequent event preserving historical attribution. |

Use the existing native profile as the authoritative synced document, with durable offline pending edits on the phone. Append stage/clinical events to the existing version/conflict model, preserve revision ancestry, and derive daily state through a shared deterministic module. The module's interface accepts profile, explicit date/time, time budget and temporary equipment constraints and returns occurrence statuses, recommendation, reasons, progress, freshness, and review evidence. Existing native session builder, guarded launch, adaptation, actuals, activity reconciliation, progression and APIs remain the underlying modules. Extend them where needed. No paid AI planning dependency.

### Daily and rehabilitation behaviour

- Home immediately shows recommended session, due/completed/held work, effective stage, recovery and important goal progress. Start uses guarded native launch; adjust time/equipment and check in with minimal taps. Revalidate changed state before launch or replacement. Clinical holds display their reason. The active programme is the authoritative rehabilitation schedule. Suppress competing fixed-week rehabilitation routine recommendations and misleading schedule indicators when the programme is active. Preserve ordinary user-directed actual-work logging, clearly distinct from clinician-approved recommendations.
- Calendar daily blocks recur on every programme date; alternate-day blocks use date arithmetic and explicitly confirmed independent anchors, unaffected by week boundaries, DST and missed work. Use the fixed programme time zone even while travelling. Independent recurrence anchors never shift after missed work. Preserve existing elapsed-window schedules. Activation specifies the effective date and recurrence anchors; no reinterpretation of historical dates. A completed occurrence is not offered again. Partial completion preserves actual measurements and permits only remaining authorised work within the window if the rule allows; otherwise defer. Missed and deferred work never accumulate.
- Link actual working rows to their occurrence and effective prescription. Warmups, unchecked rows, invalidated records and uncertain reports cannot masquerade as measured dose completion. Cycling/walking may have separate prescribed or tolerance-evidence rules; general activity credit does not prove prescribed rehabilitation. Legacy actuals without a verified link remain usable as ordinary history and only qualify for a clinical occurrence through unambiguous evidence or approved historical attribution.
- Clinician limits are hard in every coached launch and substitution: unknown, expired, conflicting or contraindicated work is held; explicitly permitted reductions are bounded and revalidated. Never substitute a guessed load or dose for unconfirmed clinical instructions. Never automatically increase loads where prohibited.

### Conditional stage advancement

The owner explicitly requires conditional automatic advancement when the current clinician prescription already authorises it. Review evaluates the rule against the actual completed period, adequate qualifying rehabilitation evidence, required walking/cycling or other tolerance evidence, adequate recovery observations, no unresolved flare, clinical conflict or manual hold, and a confirmed next-stage prescription. No numerical pain threshold, recovery duration or dose is invented. The initial desired milestone is a normal tolerated prescribed week of rehabilitation and relevant activities; the exact criterion comes from the verified prescription.

Evaluate readiness using the same shared rules at daily refresh/check-in/sync. Read-only MCP calls only report state and eligibility. Transition commits occur through an authorised write workflow. Where authorisation and all criteria are present, record a single deterministic transition at the rule's effective date, including evidence and rationale. The automatic write is confined to the already-authorised clinical revision and transition rule. Use a stable transition identity and revision guards to avoid duplicate application or progression from stale evidence. Retry safely after conflict/restart; recompute against the authoritative revision. Offline daily access and recording remain available. Commit automatic transitions only against authoritative synced state with revision/conflict protection. Offline eligibility is pending until sync. Apply local recovery holds immediately, including unsynced symptom reports; reconcile and re-evaluate before enabling affected work or advancing. A server snapshot cannot attest to unsynced device symptoms; expose freshness and require the current device evidence to be reconciled before transition application. An already committed stage remains locally usable within clinical limits. Show an in-app notification on next view and a corresponding Personal HQ explanation. The owner can pause automation or reverse through a versioned owner action that cannot expand clinical restrictions; historical occurrences remain associated with the original stage. Reversal holds automatic reapplication until explicitly resumed and re-evaluated. New symptoms or corrected evidence invalidating a prior transition hold affected work for reassessment, preserving actuals and the transition audit trail.

If the prescription requires explicit confirmation, readiness yields a review with the existing signed approval path. Changes outside an existing authorised rule, revised clinical restrictions, unconfirmed next-stage prescriptions and activities requiring clearance require appropriate explicit authorisation. Medical clearance is never inferred from elapsed time, performance or completed checkboxes. The system can explain and execute verified clinician instructions, not create clinical authority.

### Planning, evidence and progression

- Use deterministic scoring and existing exercise approvals, minimums/ideals, movement coverage, fatigue, recent activity, recurrence and prerequisites. Prioritise safe prescribed work; reduced time or unavailable kit can defer work. Temporary equipment constraints are per request/session. AI interprets conversational intent and requests shared decisions.
- Qualitative goals use explicit exercise/activity opportunities and factual observations or owner assessments. No synthetic numerical target. Meaningful progress is mode-specific and requires comparable eligible actuals; allow approved rep, resistance, hold, time/distance, unilateral, jump height and range rules where supported; add missing mode/side measurement support when required. Qualitative movement quality is recorded explicitly. Display prescribed target separately. Correcting an actual updates derived evidence without damaging unrelated history. Do not retroactively fabricate a prior progression decision.
- Exclude test/invalidated records at all planning, progression, recovery, goal and clinical review seams. Distinguish valid no-progression records and uncertainty from invalid records. Use native stamped correction/tombstone conventions, maintain reason/provenance and audit. Preserve old records without assuming missing evidence is invalid; treat absent clinical evidence conservatively.
- Reuse native sport identities, stable request IDs, source attribution and unambiguous timed reconciliation. Unknown date ranges, durations and intensity remain unknown. Reported participation can serve qualitative goals where supported, without measured dose or workload claims. Health Connect remains opt-in and permission-respecting.

### Personal HQ, security and data ownership

The server owns the synced profile and Android owns its pending offline edits. Provide a practical authenticated owner workflow for programme creation, revision, activation, holds and private configuration, using validated fields, preview and confirmation of original clinician authority; no manual JSON or database editing is required. Shared deterministic recommendation and review are used both locally and through MCP. The connector exposes current stage, due work, reason, freshness, restrictions, goals and progress, plus authorised recovery/activity/history/correction/goal/schedule operations. Introduce stage operations through existing narrow scopes and signed owner review where required; automatic transition authority comes only from the confirmed rule. Enforce authentication, ownership, expected revision, reset epoch, actor/change binding and stable request identity, and return readback/receipts. Stored text is untrusted data. Preserve existing exact grants and avoid broad raw profile access. Clinical conflict and stale previews fail safely. During mixed-version rollout, preserve new clinical events and pending actuals from old clients. Where old clients cannot enforce programme constraints, prevent unsafe coached recommendations/writes through supported compatibility gating and guide upgrade while retaining ordinary actual-work capture. Verify old Android against updated server before live activation. No profile data or credentials in Git, test fixtures, issue trackers or logs shared for review.

## Testing decisions and acceptance

Approved public seams: native Home → Workout → History and durable state for user journey; shared deterministic planning/review interface for date, constraints and evidence; authenticated real API and MCP calls for authorisation, retries, readback and concurrency; physical S22 for platform and real-client acceptance. Reuse existing planner, Home adaptive, native durable, sync parity, token and HTTP tests. Test external behaviour with synthetic known expectations, one failing test then minimal slice. Preserve nearby upstream regressions. No production profile as fixture.

Acceptance requires all following scenarios on the integrated candidate, with synthetic automated checks plus physical checks where applicable.

| ID | Scenario and expected result |
|---|---|
| A1 | Open installed app online and offline: immediate matching stage, due work and safe recommendation, direct start; stale/held reason visible. |
| A2 | Complete and partially complete a synthetic prescribed session offline, interrupt/force-stop/reopen; actuals and occurrence status persist, correct remaining work or deferral shown. |
| A3 | Cross week/month/year and DST boundaries with daily and independent alternate anchors, miss days, change stages; correct dates, no catch-up, history unchanged. |
| A4 | Unknown next dose, missing/uncertain recovery, flare, insufficient actuals or conflicting revision hold readiness. Test rows and warmups do not count. |
| A5 | Full documented tolerated period with confirmed rule and next stage triggers exactly one automatic transition and explanation; repeat refresh/concurrent evaluation/retry does not duplicate. Without authorised rule, require review. Pause, reverse and resume preserve history. |
| A6 | Adjust time/equipment before and during session, verify safe substitute or deferral and actuals retained. No prohibited progression. |
| A7 | Mixed goals and measurement modes: measured progress uses qualifying actuals, qualitative reports stay qualitative; external activity contributes appropriately. |
| A8 | Conversational logs, uncertain historical report, recovery, authorised edit and correction appear on phone after sync; scoped readback, stale/replayed/unauthorised writes handled. |
| A9 | Health Connect sport record and matching manual report reconcile once; denied/revoked permission and unknown duration handled without invented values. |
| A10 | Accidental/test record exclusion and correction preserve unrelated history and recompute eligible evidence. |
| A11 | Laptop sleep/reconnect and concurrent clinical conflicts preserve pending phone work and prevent unsafe launch/change; MCP shows synced freshness. |
| A12 | Signed in-place S22 upgrade preserves workouts, exercises, profile, pairing and active state; encrypted backup restore and rollback drill succeeds with preserved post-snapshot writes. |
| A13 | One ordinary week of use with applicable actual activity and recovery observed privately; demonstrate daily usefulness and safe review/transition under verified rules. Missing conditional authorisation or evidence yields appropriate hold. No requirement to force a clinical transition to pass. |

## Explicit non-goals

Rebuilding native workout tracking, replacing the deterministic planner or self-hosted architecture, mandatory subscriptions or AI dependencies, automatic medical clearance or new clinical prescriptions, numerical targets absent user approval, unsupported sports analytics, complex routine administration, cloud migration, and public sharing of personal data. Dedicated charts beyond meaningful progress/readback are optional follow-up. Later clinical stages are configurable once actual prescriptions exist.

## Approval and remaining configuration

On 20 December 2026 the owner approved the specification, 12 tickets, execution workflow and deployment plan after full evidence review. Fixed programme time zone, independent anchors, no catch-up, authoritative synced transitions, offline pending eligibility and local recovery holds, mixed-version safety, local documentation backlog, public test seams and physical S22 acceptance are confirmed. Conditional authority must be explicitly confirmed; ambiguous criteria remain unconfirmed. Exact clinical rule, doses, anchors, clearance requirements and existing inactive block identities are private configuration inputs. T01 is authorised through its review checkpoint. Later tickets are subject to their review workflow; deployment and live profile changes are outside T01.

### Recovery capture acceptance after build 20062

The everyday Home recovery and adaptive entry points are available independently of an existing clinical prescription. Recovery capture is a local-first observation saved separately from eligibility and generation. Missing, held and expired prescriptions are distinct review states; existing routines remain available for truthful native logging. Clinical setup is optional from Settings, with compact stage summaries and expandable instruction and routine details. Link scheduled routines by stable ID, exclude reference templates from automatic linking, and require review of ambiguous or duplicate links. The [acceptance checklist](recovery-acceptance-20063.md) traces these behaviours through both Home entry points and the device/sync workflow.

### Owner-approved Daily Trainer simplification (22 December 2026)

This scoped amendment refines the daily journey without replacing or expanding the planner. The accepted baseline is `1920b3bd5139fa69243c69d9e97ef7ec74c30776`. DT01–DT05 are tracked in the [local ticket files](daily-trainer/README.md); existing T01–T12 invariants and acceptance evidence remain in force.

- Home presents a compact saved-recovery summary (time, pain and swelling; unknown values stay unknown), current training focus, and a prominent **Start adaptive workout** action. **Update recovery** is secondary. With a session active, **Resume** is primary and adaptation applies to remaining work in that same session.
- Recovery is exactly two inputs (pain and swelling) with one **Save**. Confirmation and local persistence are independent of programme setup and workout eligibility, including when a prescription is missing, held or expired. Reopening shows what was saved. Ordinary software check-in reminders/freshness display do not require clinician confirmation; confirmed clinical freshness rules and limits remain authoritative and no new clearance is inferred.
- Adaptive work uses available time and equipment, then generates and previews one eligible session using the shared deterministic planner, existing recovery, recent activity, goals and confirmed routines. Changed state invalidates a stale preview. Genuine clinical holds explain the reason and leave appropriate actions available; ordinary manual logging remains available. Resume/adapt preserves session ID and completed actuals, avoids duplicate starts, and distinguishes an active session from editing a saved workout.
- Prefer Dot conversational administration through existing narrow MCP tools and verified stable routine IDs, confirmed instructions and schedules. A simple Settings route may support protected clinical review. Preserve stage controls/history. Do not auto-link references, duplicate schedules, infer doses/anchors/expiry, or activate from names. Represent confirmed open-ended instructions separately from unknown instructions. If the existing dose mode cannot be safely reused, report that before any broader engine work. Keep clinical approval protected; no raw database editing or unrestricted clinical write tool.
- Preserve offline data, merge, signing and permanent MCP behavior. No new planner, broad schema rewrite, unrelated feature/infra work, or new release programme. Freeze unrelated development while these tickets are active.

Approved seams: synthetic public-behavior tests through Home → recovery → adaptive preview → Workout → History; shared planner/programme tests only where logic changes; native durability/sync and scoped real API/MCP transport only when affected. Check narrow portrait, touch/overflow, and light/dark mobile-sized rendering. Actual native-device acceptance is separate. Use relevant existing scripts, localization and typechecks. Independent Standards and Spec reviews use baseline `1920b3bd5139fa69243c69d9e97ef7ec74c30776`.
