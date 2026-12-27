# Contributing

## Development workflow

1. Branch from the latest `dev` and make focused changes.
2. Install dependencies with `npm ci --ignore-scripts`.
3. Run `npm run check` and relevant additional checks from [verification](docs/verification.md).
4. Open a PR targeting `dev` with the motivation, scope, compatibility impact and test results.
5. Verify the combined revision on disposable installations. Request explicit approval before promotion to `main` or publication. See the [platform migration plan](docs/framework-migration.md) and the separate [legacy archive policy](docs/releases.md).

Use `npm run format` for formatting, `npm test` for build and unit/integration tests, and `npm run test:package` for build and tarball checks. CI checks out the exact Git revision; do not assume SHA-1 object IDs.

## Repository conventions

Use the repository’s ESLint and Prettier configurations, TypeScript strict settings and existing test conventions. Keep package exports explicit, add public declarations when extending APIs, and do not edit generated distribution files. Migration SQL is append-only once released. Keep PRs narrowly scoped; report intentional compatibility changes and any unrun checks.

For documentation-only changes, run the combined check, verify relative links and execute code samples using built workspace packages. Package README changes affect packed archive bytes, so never republish an existing version just to update documentation.

## Review checklist

- New or changed behavior has regression tests.
- Public API, examples and package export maps agree.
- The change is independent of any specific consumer; tests use fictional fixtures.
- Browser code does not include database or secret-bearing dependencies.
- Authorization, migrations, backwards compatibility and rollback are addressed where relevant.
- CI remains read-only by default; no live data or credentials are used.
- Review platform installation, secret isolation and compatibility. Check staged contents and exact dependency versions for archive changes.

Record durable architecture decisions in [docs/decisions](docs/decisions). Use issues and PRs to track implementation work rather than maintaining dated progress checklists in reference documentation.
