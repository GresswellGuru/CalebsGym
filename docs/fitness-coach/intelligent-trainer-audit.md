# Intelligent personal trainer — current-state audit

Audit date: 20 December 2026. This is the evidence-based starting point for the [product specification](intelligent-trainer-spec.md) and [build backlog](intelligent-trainer-tickets.md).

## Baseline and source hierarchy

- Repository `GresswellGuru/CalebsGym`, native checkout `/home/forrest/CalebsGym`, branch `personal-hq/fitness-coach-kickoff`, HEAD `d21724eb216e99b778502f90535fa22e1f524cef`, matching origin at inspection.
- `personal-hq/rehab-stage-review` remote HEAD `4548edced82d8cab47c0bdb0fb3e86aa72ac12b8` is exactly one commit ahead. Integrate it first and retain its tests and read-only interface while migrating callers to persisted programme state. Its review computation is reusable, but its caller-supplied stage/anchors, loose completion check and unconditional clinical hold need replacement at their existing seams.
- The active laptop deployment is running the kickoff commit, with healthy API/web/MCP and a verified backup reported for 19 December. An older separate stack exists. Live connector discovery and authenticated summary read succeeded. The new branch is undeployed.
- Original [specification](specification.md), [handoff](handoff.md), [architecture](architecture.md), [implementation plan](implementation-plan.md), [reuse map](reuse-and-gaps.md), [upstream audit](upstream-audit.md), [release assessment](release-readiness.md) and acceptance/operations documents remain historical evidence. Some predate direct editing and the working deployment. The new specification governs future tickets after approval.

## Detailed evidence

| Area | Existing implementation and tests | Disposition |
|---|---|---|
| [Rehabilitation and recovery](intelligent-trainer-audit-rehab.md) | Versioned profile, dose and elapsed-window rules, historical reports, separate read-only stage branch | Integrate branch, persist calendar programme, attribute actuals, qualify review and conditional transitions |
| [Planning, measurements and Android UX](intelligent-trainer-audit-planner.md) | Deterministic planner, shared native session builder, progression, treatment bounds, adaptation, activity identity and native persistence | Reuse; connect daily Home, temporary equipment, evidence eligibility, qualitative goals and missing measurement behaviours |
| [Personal HQ, sync and operations](intelligent-trainer-audit-integration.md) | Scoped writes, history, approval adapter, merge, native bridge, encrypted backups and deployed service | Extend stage and daily interfaces, preserve permissions, verify real client and device lifecycle |

## Material gaps and configuration

Essential engineering gaps are authoritative stage state, fixed calendar recurrence, evidence qualification, safe conditional stage changes, immediate daily Home experience, initial equipment constraints, qualitative goal opportunities and cross-client integration. Existing activity identity, history correction, timed/unilateral work, measured jump/range data, recovery and adaptive logging already provide the starting interfaces. Existing elapsed-window scheduling must continue to work. Device sync, real sports imports, signed upgrade and restore are acceptance gaps, not evidence of absent implementations.

Profile configuration is separate. The actual clinician document, current prescription version, confirmed dose, stage and anchor dates, any authorised conditional transition rule, goals and legacy test-record identities must be verified privately. The owner reports future inactive blocks already exist; reuse them after checking rather than creating duplicates. Exact doses and actual records are not reproduced in Git. This audit does not establish the patient's clinical readiness.

## Evidence limitations

Source and test cases were inspected, Git and runtime metadata were checked, and a read-only authenticated connector summary succeeded. No tests were rerun, no production code, profile or deployment was changed. Historical test results remain in the original release documentation and are not current pass claims. No personal records were retained in the audit. Physical-device acceptance remains pending.

The public repository has issues disabled and no `ready-for-agent` label. The local backlog is the reviewable planning record as approved by the owner on 20 December 2026. Publication must use software-only synthetic examples.
