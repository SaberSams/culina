# Contributing

## Development workflow

1. Branch from the latest `dev` and make focused changes.
2. Install dependencies with `npm ci --ignore-scripts`.
3. Run `npm run check` and relevant additional checks from [verification](docs/verification.md).
4. Open a PR targeting `dev` with the motivation, scope, compatibility impact and test results.
5. Verify the combined revision on disposable installations. Request explicit approval before promotion to `main` or publication. See the [database migration guide](docs/database.md) and [template decision](docs/decisions/007-single-app.md).

Use `npm run format` for formatting, `npm test` for unit and integration tests and `npm run build` for the production application. CI checks out the exact Git revision. Do not assume SHA-1 object IDs.

## Repository conventions

Use the repository’s ESLint and Prettier configurations, TypeScript strict settings and existing test conventions. Keep database and provider code on the server. Edit source SQL and fixtures instead of generated modules or snapshots. Migration SQL is append-only once released. Keep PRs focused and report compatibility changes and unrun checks.

For documentation-only changes, run the combined check, verify relative links and execute code samples. Never republish an existing package version to update archived documentation.

## Review checklist

- New or changed behavior has regression tests.
- Public routes, server contracts and examples agree.
- The change is independent of any specific consumer and uses fictional fixtures for testing.
- Browser code does not include database or secret-bearing dependencies.
- Authorization, migrations, backwards compatibility and rollback are addressed where relevant.
- CI keeps read-only permissions and uses only disposable test data and credentials.
- Review platform installation, secret isolation and compatibility. Check staged contents and exact dependency versions for archive changes.

Record durable architecture decisions in [docs/decisions](docs/decisions). Use issues and PRs to track implementation work rather than maintaining dated progress checklists in reference documentation.
