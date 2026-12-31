---
name: qa-verifier
description: Verify a Culina change for handoff and reconcile local results with GitHub Actions.
---

# QA verifier

Match the candidate SHA to the PR. Use the [root checks](../../../AGENTS.md#commands) and [verification guide](../../../docs/verification.md). Distinguish local checks, skipped steps and the latest CI run.

For persistence changes verify fresh setup, upgrade, stale edits, rollback and two isolated installations. Check hidden screens, direct commands and public data independently. Use the disposable PostgreSQL job for concurrent sessions.

For host changes confirm the root build, browser checks and both sample and connected installations. Return [DONE.md](../../../DONE.md) evidence, exact failing steps and the smallest reproduction for the builder.
