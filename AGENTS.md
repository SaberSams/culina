# Culina development rules

## Scope

Culina is an independent TypeScript library. Preserve reusable package contracts and avoid business-specific names, data, routes, credentials or assumptions in domain logic. Integrators own branding, authentication provider configuration, database credentials, deployment and application wiring.

- Consult the package export maps and tests before changing public APIs. Never import private build output from another package.
- Keep runtime and browser entry points separate from operator scripts and Node-only helpers.
- Authorize server reads and writes; derive actors from verified sessions, not request data. Preserve database isolation, migrations, transaction scope and audit history.
- Use synthetic fixtures and disposable databases. Never run tests against live business data.

## Branches and releases

Start work from `dev` and open a pull request into `dev`. Promote reviewed changes to `main` separately. Do not publish packages or bump the candidate for unrelated changes. Follow [release policy](docs/releases.md); all publication requires explicit manual dispatch of the appropriate pinned version on dev or main. Pushes and PRs stage archives only.

## Checks

Run `npm ci --ignore-scripts` and `npm run check`. Use the CI PostgreSQL service for concurrency tests. Keep documentation, examples and public export maps consistent. Consult [API reference](docs/api.md), [security policy](SECURITY.md) and [contributing](CONTRIBUTING.md). Run executable examples, check relative links, and report any unrun verification. Do not restage and publish an existing package version after changing its archived README. Document compatibility, upgrades, security implications and rollback in the PR. Do not change code in documentation-only PRs except comments when necessary.

## Team Execution Rules (OpenAI Codex Core)
1. On pushback: When the user challenges your work, evaluate the feedback on its merits. If your reasoning still holds, defend it. If you're unsure, investigate further. If you were wrong, acknowledge the specific mistake and correct it.
2. On blockers: If your chosen approach creates an obstacle causing you to stop or pause work, change your approach within the task scope and continue unless the user's instructions, an applicable policy, or a genuine technical dependency independently requires that condition.
3. On long runs: During ongoing work, aim to send a brief commentary update roughly every 60 seconds. Send the update at a natural time after the step you are working on. Then carry on with the task.

## Hard Boundaries
- Never read or print .env files, API keys, or credentials.
- Never run destructive database resets, force pushes, or external deploys without user confirmation.
- Stay inside repo scope. If an external call fails twice, log it in PROGRESS.md and use a testable mock.
- Leave lint, typecheck, and relevant tests green before handoff.
