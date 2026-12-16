# Development handoff

The [original v1.0](specification.md) is stored unchanged. See [traceability](reuse-and-gaps.md), [source audit](upstream-audit.md), [architecture](architecture.md), [implementation plan](implementation-plan.md), and [setup](tooling.md). No material product conflict was identified. The Cloud slice exercises the local planner and native recording earlier than the physical deployment gate, as requested.

The first slice covers synthetic completed-session goals and straight rep rows. It checks the native progression and warmup output before the one-off launch. Automated restart uses the real store and native file adapter with a simulated Capacitor filesystem. This is a callable integration seam for testing and later Home wiring. Real policy persistence, symptom capture, substitutions and mid-session replanning remain outside the slice.

Onboarding at upstream commit `1160bc003c7f568482331a089dcba18e6a472036` passed web build, type check, native localization check, proxied API smoke checks, 1,177 API tests and 218 MCP tests. The frontend baseline had 11,904 passes and two reproducible StreakCalendar failures when its fixture crosses a month boundary. Calendar code stays outside this change.

Next verify stock offline recording, restart, reconnect, Health Connect behavior and restore on the physical Android device and private laptop. Then add persisted synthetic goal and symptom inputs with conflict handling before exposing a Home launch. On-device acceptance also includes the real workout interaction, timing, accessibility and dark mode.

For this slice, the Node 26 frontend type check and production build passed. The focused Vitest run passed 336 tests across the planner, stock session builder, session construction, warmups, progression, mobile durability and workout UI suites. The mobile durability case checks route navigation, a blocked launch, explicit completion of one set, and exactly one restored workout after clearing WebView storage and reloading from the simulated native file. The full repository suites were last run at onboarding.
