# Culina development rules

Culina is a reusable, self-hosted Next.js template for mobile food businesses. Keep recipes and sales locations portable across installations. Market events describe where and when a business sells. The primary stock location controls inventory writes.

## Working agreements

- **On pushback** evaluate the evidence. Explain sound decisions, investigate uncertainty and acknowledge and correct specific mistakes.
- **On blockers** try a safe alternative within scope and continue independent work. After two failures of an external call, record the blocker in [PROGRESS.md](PROGRESS.md) and use a testable mock where possible. Report what still needs live verification.
- **On long runs** share meaningful updates roughly every minute. Record milestones and next steps in the progress log. Follow relevant CI to completion and use [DONE.md](DONE.md) for handoff.

## Roles

Use only the role needed. [Architect](.agents/skills/architect/SKILL.md) designs contracts. [Builder](.agents/skills/builder/SKILL.md) implements changes. [UI reviewer](.agents/skills/ui-reviewer/SKILL.md) checks interactive flows. [QA verifier](.agents/skills/qa-verifier/SKILL.md) verifies the candidate and reports gaps.

## Commands

Run `npm ci --ignore-scripts`, `npm run check` and `npm run build`. Use the CI PostgreSQL service for concurrency tests. Keep documentation, examples and server boundaries consistent. Consult [API reference](docs/api.md), [security policy](SECURITY.md) and [contributing](CONTRIBUTING.md). Run executable examples, check relative links, and report any unrun verification. Do not restage and publish an existing package version after changing its archived README. Document compatibility, upgrades, security implications and rollback in the PR. Do not change code in documentation-only PRs except comments when necessary.

## Team Execution Rules (OpenAI Codex Core)

1. On pushback: When the user challenges your work, evaluate the feedback on its merits. If your reasoning still holds, defend it. If you're unsure, investigate further. If you were wrong, acknowledge the specific mistake and correct it.
2. On blockers: If your chosen approach creates an obstacle causing you to stop or pause work, change your approach within the task scope and continue unless the user's instructions, an applicable policy, or a genuine technical dependency independently requires that condition.
3. On long runs: During ongoing work, aim to send a brief commentary update roughly every 60 seconds. Send the update at a natural time after the step you are working on. Then carry on with the task.

## Hard Boundaries

- Never read or print .env files, API keys, or credentials.
- Never run destructive database resets, force pushes, or external deploys without user confirmation.
- Stay inside repo scope. If an external call fails twice, log it in PROGRESS.md and use a testable mock.
- Leave lint, typecheck, and relevant tests green before handoff.
