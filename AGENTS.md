# CalebsGym development

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the relevant sections of [CLAUDE.md](CLAUDE.md). Match upstream conventions and keep the fork easy to rebase.

For Personal HQ work, start with the [handoff](docs/fitness-coach/handoff.md). Use the repository skills under .agents/skills for TDD, module design and unresolved product decisions. Read their SKILL.md directly if skill discovery is unavailable. The kickoff request authorizes routine engineering decisions. Ask about test seams only when a choice materially affects the agreed behavior or safety.

Implement one user-visible slice at a time. Start with a failing public-behavior test using synthetic data, then add the smallest implementation and run nearby upstream tests. Keep planner logic deterministic and exercise logging in openGym. Treat clinician restrictions as hard constraints at every recommendation and replacement seam. Keep personal health data, credentials and generated code graphs out of Git.
