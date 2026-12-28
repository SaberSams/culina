# Culina development rules

Culina is a reusable, self-hosted framework for mobile food businesses. Keep recipes and sales locations portable across installations. Market events describe where and when a business sells. The primary stock location controls inventory writes.

## Working agreements

- **On pushback** evaluate the evidence. Explain sound decisions, investigate uncertainty and acknowledge and correct specific mistakes.
- **On blockers** try a safe alternative within scope and continue independent work. After two failures of an external call, record the blocker in [PROGRESS.md](PROGRESS.md) and use a testable mock where possible. Report what still needs live verification.
- **On long runs** share meaningful updates roughly every minute. Record milestones and next steps in the progress log. Follow relevant CI to completion and use [DONE.md](DONE.md) for handoff.

## Roles

Use only the role needed. [Architect](.agents/skills/architect/SKILL.md) designs contracts. [Builder](.agents/skills/builder/SKILL.md) implements changes. [UI reviewer](.agents/skills/ui-reviewer/SKILL.md) checks interactive flows. [QA verifier](.agents/skills/qa-verifier/SKILL.md) verifies the candidate and reports gaps.

## Commands

Run from the npm workspace root with Node 22.14+ on 22.x or Node 24+. Use strict TypeScript, Next.js, React and PostgreSQL.

- Before handoff run `npm ci --ignore-scripts`, then `npm run check`. This covers lint, formatting, types, workspace builds, tests, package consumers and reference checks.
- For focused work use `npm run build`, `npm run lint` or `npm test`. Use `npm run platform:build` or `npm run demo:build` for the affected host.
- Check relevant [CI jobs](.github/workflows/ci.yml), including PostgreSQL concurrency. Run changed examples, check relative links and report unrun checks. See [verification](docs/verification.md).

## Boundaries

- Branch from `dev` and open PRs into `dev`. Preserve SHA-256 Git support. Require explicit approval for merges, force pushes, changes to `main`, deployments, releases and downstream applications.
- Follow [archive policy](docs/releases.md). Leave unrelated candidates alone. Publication requires manual dispatch of the approved pinned version. Never republish a changed archive at the same version. Pushes and PRs must not publish.
- Stay within repository scope. Never read or print real `.env` files, API keys or credentials. Keep business data, branding and deployment settings out of shared logic.
- Use synthetic fixtures and disposable databases only. Never touch live data or rewrite historical SQL or checksums. Destructive resets require explicit approval.
- Enforce [server authorization](SECURITY.md) for reads and writes. Derive actors from verified sessions. Preserve installation isolation, transaction scope, audit history and disabled data. Keep migrations operator-only.
- Keep the [platform, demo and standalone export](docs/decisions/005-framework.md) distinct. Separate browser, server and operator imports. Check export maps and tests for [API changes](docs/api.md). Never import another package’s private output.
- Follow [contributing](CONTRIBUTING.md). Keep docs, examples and exports aligned. Documentation-only work may change necessary comments, never behavior. Describe compatibility, upgrades, security and rollback in the PR.
