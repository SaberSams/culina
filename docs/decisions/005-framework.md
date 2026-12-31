# ADR 005 — Ship one application from the Culina repository

> Historical decision. [ADR 007](007-single-app.md) describes the current installation and distribution model. Links below refer to the earlier revision.

**Proposed for review** in [Phase 27.2](https://github.com/SaberSams/culina/issues/3). Applies to the standard installation. Retains the component boundaries in [ADR 001](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/docs/decisions/001-package-boundaries.md), the database lineage in [ADR 002](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/docs/decisions/002-database-lineage.md) and the dashboard composition in [ADR 004](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/docs/decisions/004-dashboard-package.md). Changes the default distribution decision in ADR 001 once verified.

## Context

The [architecture audit](https://github.com/SaberSams/culina/pull/30) found a complete application host behind an archive export and a demo already consuming the nine local workspaces. Requiring a repository per business with its own pins turns every framework change into an adoption project. The target is a single maintained application with installation-specific data and credentials. Owners need to edit ordinary settings without touching code.

## Decision

Build the persistent Next.js application from the root lockfile. Keep the existing path `starter/` as the platform root for this transition. It already owns the routes, server actions, OAuth, adapters, styles and operator entry points. Demo re-exports and tests reference that path. A directory move would obscure the distribution change and add no runtime isolation. Reconsider `apps/platform/` separately if removing the exporter makes the old name misleading. Never copy the app into a second maintained source tree.

| Layer | Home and dependency direction |
| --- | --- |
| Installation | One Node runtime and public origin per deployment. One dedicated database, runtime login, separate operator login, OAuth app, session key, owner set and cache namespace. Never route to another business from a request field. |
| Framework | Keep core, auth, admin, db and dashboard as internal workspaces. Preserve package entry points and server/browser export restrictions. Add settings and registry contracts where shared, keeping database and framework adapters outside pure validators. |
| Business logic | Keep kitchen, catalog and costing cohesive. Map capabilities onto existing services through descriptors. Avoid splitting atomic work across packages. |
| Presentation | Reuse UI primitives and server dispatch. Public theme components receive a typed projection, authorized asset URLs and presentation tokens. Extensions use reviewed component or adapter registrations at build time. No executable code from settings. |
| Delivery | The platform and sandbox are distinct builds. Preserve the legacy exporter as an optional compatibility consumer. Only that consumer needs local archives. A source version and exact revision identify a build. Database ledgers, business configuration versions and historical package pins have distinct meanings. |

## Configuration and access

1. Parse a server-only infrastructure allowlist from environment variables. Validate origin, database TLS, OAuth, session material and deployment environment independently. Infrastructure, operator secrets and actor identity are never editable settings.
2. Start from typed framework defaults. For an unconfigured installation, import validated non-secret legacy environment preferences once under operator control. Preserve existing location IDs, financial semantics and stored data. Record a schema version and optimistic revision.
3. Read the installation's settings and activation records. Apply ordered, tested schema upgrades in the operator process. Overlay validated persisted fields on defaults. Unknown future versions, invalid combinations and missing required fields block readiness. Do not silently reset existing owners' settings.
4. Allow explicit development-only overrides of presentation fields last. Deny these overrides in hosted production and previews. Validate the resolved object again. Export only the appropriate public or authorized view. Keep secrets out of props, logs and serialized errors.
5. On an owner edit, recheck the verified session and active role, compare the revision, validate all dependencies, write the setting and audit event in one transaction, then refresh affected routes and settings snapshots. Cache the connection pool independently. Recheck module access even when a stale tab submits a command.

The registry describes each implemented ID, display name, input validator, feature dependencies, storage requirements, permissions, paths, navigation and operator initialization hook. Plan storage separately from activation. Production needs catalog and costing storage, which by itself grants no screen permissions. Enforce the intersection of registration, activation, active membership and operation permission for every protected request. Public pages also require publication approval and enabled projections. Disabling a feature preserves data.

## Database and delivery invariants

Retain the read-only installation entry and operator-only migration entry. A separately managed configuration schema can use the existing application migration helper with a stable lock and append-only ledger. This avoids adding unmanaged objects to the schemas compared by the current structure check. Keep grants, migration history, advisory locks, leased sessions, revision checks, audit rows and historical records. A provisioning retry cannot add another owner. The browser wizard may report progress and consume a verified claim. It cannot run privileged SQL.

Managed installations connect individual projects to the same approved Git revision. Stage candidates before assigning domains. Run installation-specific checks and any controlled migrations outside the runtime. A failed gate holds that installation. A pinned copy needs an explicit upstream revision update and the same checks. See the [migration plan](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/docs/framework-migration.md) for operational details.

## Alternatives and consequences

- A copied template permits arbitrary code changes but creates update drift. Keep the optional export for existing consumers.
- Independently published packages permit selective upgrades but require registry credentials, aligned peers and application-specific wiring. Keep the public contracts while reducing release work.
- A shared database or request-selected tenant requires new isolation guarantees throughout the stores and caches. Independent databases preserve the current security model at the cost of more projects, connections and upgrade checks.
- Moving every directory now would risk breaking export maps, tracing, fixtures and operator scripts simultaneously. Retaining workspaces keeps TypeScript build ordering and explicit interfaces, with a small ongoing cost in manifest maintenance.

The first phase changes delivery only. Dashboard-managed settings, owner onboarding, reusable website themes and automated promotion remain gated work. A new release, main promotion or destructive migration is outside this decision.
