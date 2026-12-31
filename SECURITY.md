# Security policy

## Reporting a vulnerability

Report suspected vulnerabilities privately to the repository maintainer through a private GitHub security advisory, if enabled, or an existing private maintainer contact. Do not post credentials, customer data, exploit details or database dumps in public issues. Include the affected application revision, a minimal synthetic reproduction and expected impact. The maintainers have not committed to a response-time SLA.

## Application boundaries

The [Next.js application](app) serves public pages and authorized staff routes. With no connection settings it runs a read-only fictional bakery. A configured database failure must never expose a sample dashboard. Never attach a production database to automated tests.

[Neon Auth](lib/auth.ts) verifies sessions. The server checks the branch issuer, verified user UUID and active membership in the selected installation. A successful login, provider role or matching email alone cannot authorize an operation. Use [the local operator command](docs/vercel-neon.md) to link the first owner. Verify identity independently before linking any existing actor. Keep the site protected until readiness and sign-in succeed.

Use a dedicated database and a restricted runtime login for each business. Retain independent canonical origins, Auth settings and random cookie secrets. Never commit local settings. Keep operator credentials, provider administration tokens, initial owner values and seed controls outside the application and all previews. If an integration supplies a database owner login to the web environment, correct the credential scope before deployment. Restrict access to projects and backups. Keep setup profiles private and offline. Never log SQL parameters during role creation.

Use a reviewed Git revision, locked install, compatible schema and isolated deployment settings. Keep CI read-only. Restrict deployment permissions, branches, reviewers and runners. Never expose provider administration credentials to PRs. Use narrowly scoped temporary credentials when an operator needs them. A production domain alone cannot establish which environment is running.

## Request isolation

The server restricts sign-in methods and checks the canonical origin on mutations. It rechecks the session and local membership on protected requests. Keep authorization checks on reads, photos, server actions and custom handlers. Deny access on a failed lookup. A role change or revocation applies on the next request. Do not cache personalized responses, photos or storefront projections. Previously delivered data cannot be recalled.

Reject submitted authority fields and unknown command inputs before loading records or invoking a mutation. The [request policy](docs/module-registry.md#request-policy) filters navigation, metrics and client props. Keep transactional owner and resource checks even after the route has authorized a request.

## Role policy

| Role     | Overview | Inventory  | Recipes    | Purchasing |
| -------- | -------- | ---------- | ---------- | ---------- |
| Owner    | Read     | Read/write | Read/write | Read/write |
| Manager  | Read     | Read       | Read       | Read       |
| Employee | Read     | Denied     | Read       | Denied     |

These are maximum permissions from `permits`. The application further restricts roles and enabled features. These functions do not protect network routes automatically. The application restricts catalog, costing and production extensions to owners. Custom integrations must enforce their own extension policy.

## Integration checklist

- Resolve the business and verified actor on the server for each request. Never accept an actor, role, schema, connection string or stock location as an authorization decision from the client.
- Use parameterized queries, segregate runtime and migration credentials, and keep the database and server-only imports out of client bundles.
- Restrict authenticated mutation endpoints against request forgery and abuse. Validate all untrusted input. Do not expose raw SQL errors or private recipe, inventory, supplier or quote data.
- Do not treat an empty returned row set from a guarded supplier mutation as success. Check the operation's contract and re-read authorized state where necessary.
- Protect backups, logs, private images and tokens. Revoke leaked tokens and review affected access and audit records.
- Use disposable synthetic data for tests, review dependency changes and apply migration upgrades only after backup and rehearsal.

## Dashboard integration

Resolve the installation from trusted server context for every page, action and photo request. Reject unknown installations. Bind the account lookup, kitchen, operations schema, extension policy and cache invalidation to that same database. Use separate databases and credentials for independent installations. A schema name, stock location or globally unique record ID cannot enforce this boundary.

Use `renderModule`, `submitModule` and `recipePhoto` inside authenticated server routes. Commands require both read and write access because validation can load private records. Direct calls to stores and custom routes still require independent authorization. Avoid shared caching of dashboard responses and private photos. A role change cannot retract content already delivered or cancel an authorized read in progress.

Publish only the projected `storefront` result. Even `list(true)` returns internal drafts and approvals. Treat every client component prop as visible to the browser, including fields that never render. Return only the declared fields from custom adapters. Verify the final application bundle and serialized payloads after integration.

The [dashboard adapter](lib/host.ts) binds one trusted installation and checks the exact configured origin before a mutation. Restrict the runtime login to this service. Never grant it permission to link historical actors, install the database or modify membership tables directly. Keep restored copies isolated from the original provider configuration and cookie secret. Retire legacy callback and installer credentials after verified cutover.

## Limitations

The database has no built-in cross-tenant row-level security or user-session enforcement. Direct SQL access can bypass application rules. The primary location limits stock writes. Some historical rows remain readable across locations within the same installation. Some writes use atomic guarded statements. Operators remain responsible for rate limiting, proxy trust, secret rotation, logging, reviewed releases and deployment protection.

See [architecture](ARCHITECTURE.md), [database](docs/database.md), [transactions](docs/transaction-hardening.md) and [API reference](docs/api.md).
