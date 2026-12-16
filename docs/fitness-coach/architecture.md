# Proposed architecture

Use openGym's Android app for the daily workflow and the existing profile for workouts and imported activities. Keep Personal HQ as the conversational interface. Start with a local deterministic planner that accepts a state snapshot, explicit time, and reviewed goal and restriction inputs. Return a proposal with reasons or an explicit inability to produce a valid session. Keep persistence and UI out of the planner.

Adapt the existing session builder and session-start path. Confirm the builder's candidate filtering can enforce the full clinical policy before ranking and validate the realized prescription after progression and warmups. A replacement must pass the same checks as initial generation. If no safe candidate fits, surface that outcome. Keep generic logging available for recording what actually happened. Decide the scope of restriction enforcement on manual actions against v1.0.

Reuse exercise IDs, activity merges, progression, workout execution and sync. Derive coverage from bounded recent history and goal mappings. Consider storing only the reviewed policy and mappings with the profile after verifying schema migration, privacy and conflict handling. For the first slice use synthetic configuration. Validate missing, ambiguous or stale restrictions before producing a proposal. A conversational suggestion cannot relax a restriction.

For connected reflection, try an explicitly approved summary export first. Use existing scoped MCP interfaces only if Personal HQ supports an approved private transport. Keep deployment, conversation and proposed remote writes outside the offline execution path.
