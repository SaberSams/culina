# Security policy

## Reporting a vulnerability

Report suspected vulnerabilities privately to the repository maintainer through a private GitHub security advisory, if enabled, or an existing private maintainer contact. Do not post credentials, customer data, exploit details or database dumps in public issues. Include the affected package/version, a minimal synthetic reproduction and expected impact. The maintainers have not committed to a response-time SLA.

## Application and library boundaries

Culina has a persistent [Next.js application](starter) and reusable libraries. The application supplies GitHub OAuth, encrypted host-bound session cookies, active membership lookup and origin checks through the [server adapter](docs/next-host.md). The public demo uses synthetic data. A different host must implement equivalent controls.

| Boundary       | Library provides                                                   | Host must provide                                                                                       |
| -------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Authentication | Identity normalization and principal lookup                        | Verified provider session, expiry/revocation and account linking                                        |
| Authorization  | Role upper bounds and active-owner predicates on kitchen mutations | Authorize every server entry, including reads and photos; deny on missing identity or lookup failure    |
| Isolation      | One dedicated database and one primary writable stock location     | Choose the connection using trusted server configuration; isolate database credentials per installation |
| Publication    | Approval digest, evidence checks and public projection             | Trusted storage, human review, cache invalidation and withdrawal                                        |
| Delivery       | Workspace contracts and optional archive checks                    | Trusted Git revision, locked install, compatible schema and isolated deployment secrets                 |

The general auth library recognizes GitHub and Google subjects; kitchen persistence and the admin owner guard use GitHub-backed manager accounts. Google support in the auth library is **not** Google-backed kitchen provisioning.

Keep the operator login, initial owner ID and seed controls outside the application environment. Do not commit local settings, use production databases for testing or trust a production domain variable as evidence of a production deployment. Give each installation its own restricted database role, OAuth registration, canonical origin and session key. The application uses PostgreSQL membership to establish access. Signing in alone cannot create an owner.

[Linked Neon setup](docs/vercel-neon.md#use-the-linked-neon-database) is a local operator command. The administrator provisions new logins in an empty dedicated database. Protect the local profile, database logs and backups as secrets. Generated passwords are passed as bound values to transaction-local settings for dynamic role creation. Never enable parameter logging during setup. The host accepts a single matching set of restricted Neon credentials. A provider assigning its database owner directly to the web environment must be reconfigured before deployment.

[Managed installation](docs/managed-installation.md) delegates operator access to a protected GitHub Actions environment. Treat the reviewed workflow, dependencies, runner and those able to modify them as privileged. Restrict deployment branches and reviewers. Use narrowly scoped temporary provider credentials only for the final operator step. Never put them in Vercel or expose them to PRs. If the Neon owner connection is scoped to Development, restrict project membership and keep it out of local app processes. Keep Preview and hosted applications free of administrator credentials. Secret metadata checks cannot detect edited values or every provider override.

The experimental [guided installer](docs/guided-deployment.md) is a separate, trusted operator service. Restrict access to approved pilot users. Keep provider client secrets off the demo and every business project. The installer handles short-lived authorization codes, grants and an application registration in memory. Never log callback URLs. Its worker alone requests database credentials, uses the operator checkpoints and installs Production settings. Require exclusive control of the new repository and project throughout the flow.

Fresh platform setup requires a separate operator authorization for the pinned GitHub subject. Keep the site protected until sign-in and readiness succeed. The [verified callback](starter/app/auth/callback/route.ts) uses the subject from GitHub and the attempt from encrypted state. Browser parameters cannot select an owner or an installation. The database trusts the server to verify GitHub. Restrict the runtime login to that service. It can execute the single-use claim function but cannot issue claims, read their audit rows or directly edit membership roles or status.

A claim expires after 15 minutes. Replacement invalidates sign-ins already in progress. Completion never updates an existing account. Follow [first owner recovery](docs/platform.md#first-owner-recovery) after expiry or a lost response. Keep restored copies isolated from the original OAuth registration and session key.

## Request isolation

The starter binds encrypted OAuth state and sessions to the configured origin, GitHub application, database host, database name and installation UUID when bound. It rechecks the provider subject and reads the current active account from that installation. A mismatched subject fails even on reads. A role change, revocation or settings edit applies to subsequent requests. Do not cache personalized responses, photos or storefront projections. Previously delivered data cannot be recalled.

Reject submitted authority fields and unknown command inputs before loading records or invoking a mutation. The [request policy](docs/module-registry.md#request-policy) filters navigation, metrics and client props. Keep transactional owner and resource checks even after the route has authorized a request.

## Role policy

| Role     | Overview | Inventory  | Recipes    | Purchasing |
| -------- | -------- | ---------- | ---------- | ---------- |
| Owner    | Read     | Read/write | Read/write | Read/write |
| Manager  | Read     | Read       | Read       | Read       |
| Employee | Read     | Denied     | Read       | Denied     |

These are maximum permissions from `permits`; `configureAdmin` further restricts roles and enabled features. Neither function protects a network route automatically. The persistent host restricts catalog, costing and production extensions to owners. Custom integrations must enforce their own extension policy.

## Integration checklist

- Resolve the business and verified actor on the server for each request. Never accept an actor, role, schema, connection string or stock location as an authorization decision from the client.
- Use parameterized queries, segregate runtime and migration credentials, and keep the database and server-only package imports out of client bundles.
- Restrict authenticated mutation endpoints against request forgery and abuse. Validate all untrusted input; do not expose raw SQL errors or private recipe, inventory, supplier or quote data.
- Do not treat an empty returned row set from a guarded supplier mutation as success. Check the operation's contract and re-read authorized state where necessary.
- Protect backups, logs, private images and tokens. Revoke leaked tokens and review affected access and audit records.
- Use disposable synthetic data for tests, review dependency changes and apply migration upgrades only after backup and rehearsal.

## Dashboard integration

Resolve the installation from trusted server context for every page, action and photo request. Reject unknown installations. Bind the account lookup, kitchen, operations schema, extension policy and cache invalidation to that same database. Use separate databases and credentials for independent installations. A schema name, stock location or globally unique record ID cannot enforce this boundary.

Use `renderModule`, `submitModule` and `recipePhoto` inside authenticated server routes. Commands require both read and write access because validation can load private records. Direct calls to stores and custom routes still require independent authorization. Avoid shared caching of dashboard responses and private photos. A role change cannot retract content already delivered or cancel an authorized read in progress.

Publish only the projected `storefront` result. Even `list(true)` returns internal drafts and approvals. Treat every client component prop as visible to the browser, including fields that never render. Return only the declared fields from custom adapters. Verify the final application bundle and serialized payloads after integration.

The server-only [Next.js host adapter](docs/next-host.md) binds one trusted installation, checks the exact configured mutation Origin, delegates fresh session and active account checks, and prevents private photo caching. It does not implement provider session verification, cookie management, rate limiting, deployment isolation or proxy configuration.

## Limitations

The database has no built-in cross-tenant row-level security or user-session enforcement. Direct SQL access can bypass application rules. The primary location restricts stock writes, not reads for every historical row. Some writes use atomic guarded statements rather than the transaction helper. The included application supplies OAuth state and PKCE checks, cookie sessions and mutation origin checks. Operators remain responsible for rate limiting, proxy trust, secret rotation, logging and deployment protection.

See [architecture](ARCHITECTURE.md), [database](docs/database.md), [transactions](docs/transaction-hardening.md) and [API reference](docs/api.md).
