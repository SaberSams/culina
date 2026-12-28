# Culina development rules

Culina is a reusable, self-hosted framework for mobile food businesses. Keep recipes and sales locations portable across installations. Market events describe where and when a business sells. The primary stock location controls inventory writes.

## Working agreements

- **On pushback** recheck the evidence, explain the trade-off and correct mistakes. A question alone does not change the requested behavior.
- **On blockers** diagnose the failure, try a safe alternative and continue independent work. Report the exact blocker, checks left and smallest decision needed.
- **On long runs** checkpoint milestones and the next action in [PROGRESS.md](PROGRESS.md). Resume from the verified revision. Follow relevant CI to completion and use [DONE.md](DONE.md) for handoff.

## Roles

Use only the role needed. [Architect](.agents/skills/architect/SKILL.md) designs contracts. [Builder](.agents/skills/builder/SKILL.md) implements changes. [UI reviewer](.agents/skills/ui-reviewer/SKILL.md) checks interactive flows. [QA verifier](.agents/skills/qa-verifier/SKILL.md) verifies the candidate and reports gaps.

## Commands

Run from the npm workspace root with Node 22.14+ on 22.x or Node 24+. Use strict TypeScript, Next.js, React and PostgreSQL.

- Before handoff run `npm ci --ignore-scripts`, then `npm run check`. This covers lint, formatting, types, workspace builds, tests, package consumers and reference checks.
- For focused work use `npm run build`, `npm run lint` or `npm test`. Use `npm run platform:build` or `npm run demo:build` for the affected host.
- Check relevant [CI jobs](.github/workflows/ci.yml), including PostgreSQL concurrency. Run changed examples, check relative links and report unrun checks. See [verification](docs/verification.md).

## Boundaries

- Branch from `dev` and open PRs into `dev`. Preserve SHA-256 Git support. Never auto-merge, change `main`, release, deploy or modify downstream applications. Each needs explicit approval.
- Preserve [archive policy](docs/releases.md). Leave unrelated candidates alone. Never republish an existing version after archive changes. Pushes and PRs must not publish.
- Keep credentials and business data out of code, fixtures and logs. Use synthetic fixtures and disposable databases only. Never touch live data or rewrite historical SQL or checksums.
- Enforce [server authorization](SECURITY.md) for reads and writes. Derive actors from verified sessions. Preserve installation isolation, transaction scope, audit history and disabled data. Keep migrations operator-only.
- Keep the [platform, demo and standalone export](docs/decisions/005-framework.md) distinct. Separate browser, server and operator imports. Check export maps and tests for [API changes](docs/api.md). Never import another package’s private output.
- Follow [contributing](CONTRIBUTING.md). Keep docs, examples and exports aligned. Documentation-only work may change necessary comments, never behavior. Describe compatibility, upgrades, security and rollback in the PR.
