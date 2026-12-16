# Kickoff handoff

Start with the [source audit](upstream-audit.md), [reuse analysis](reuse-and-gaps.md), [architecture](architecture.md), [slice plan](implementation-plan.md), and [setup](tooling.md).

The authoritative Personal HQ Fitness Coach Specification v1.0 was absent from the kickoff and workspace. Add the supplied original at `docs/fitness-coach/specification.md` and map its requirements before turning the provisional plan into implementation work.

The preceding Cloud onboarding validated the same audited commit on Node 26. The web build, type check, native localization check, and proxied API smoke checks passed. API passed 1,177 tests and MCP passed 218. Frontend passed 11,904 with two reproducible StreakCalendar failures when its fixture crosses a month boundary. Android and laptop deployment still need device and host checks. This branch contains documentation and development guidance only.

First proposed slice is one safe offline workout using synthetic restrictions and the existing session execution flow. Verify the final prescription after progression and warmups, then log and restart in airplane mode.
