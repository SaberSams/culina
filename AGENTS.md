# Culina development rules

## Scope

Culina is a self-hostable food business platform with reusable TypeScript workspaces. Preserve their contracts and keep business-specific names, data, credentials and assumptions outside domain logic. Keep the persistent Next.js application, the isolated demo and the optional standalone export distinct. See the [framework decision](docs/decisions/005-framework.md).

- Consult the package export maps and tests before changing public APIs. Never import private build output from another package.
- Keep runtime and browser entry points separate from operator scripts and Node-only helpers.
- Authorize server reads and writes; derive actors from verified sessions, not request data. Preserve database isolation, migrations, transaction scope and audit history.
- Use synthetic fixtures and disposable databases. Never run tests against live business data.

## Branches and releases

Start work from `dev` and open a pull request into `dev`. Promotion to `main` and publication each require explicit approval. Retain SHA-256 Git support. Keep the legacy [archive policy](docs/releases.md) separate from platform delivery. Leave the candidate unchanged for unrelated work. Pushes and PRs cannot publish.

## Checks

Run `npm ci --ignore-scripts` and `npm run check`. Use the CI PostgreSQL service for concurrency tests. Keep documentation, examples and public export maps consistent. Consult [API reference](docs/api.md), [security policy](SECURITY.md) and [contributing](CONTRIBUTING.md). Run executable examples, check relative links, and report any unrun verification. Do not restage and publish an existing package version after changing its archived README. Document compatibility, upgrades, security implications and rollback in the PR. Do not change code in documentation-only PRs except comments when necessary.
