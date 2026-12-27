# Culina architecture audit

**Baseline** [f800d202f8e5](https://github.com/SaberSams/culina/commit/f800d202f8e5b782e6dce53af735d96589395cb160dcca8b615ac801bb310891) · [migration tracker](https://github.com/SaberSams/culina/issues/1) · [Phase 27.1](https://github.com/SaberSams/culina/issues/2)

## Finding

The persistent Next.js application already exists in [starter](../starter). It has a homepage, menu, market schedule, sign-in, session callbacks, administrative routes, actions, private recipe photos and PostgreSQL adapters. Its packaging is the immediate obstacle. Its manifest points to nine missing tarballs. The root lock already links all nine internal workspaces for [apps/demo](../apps/demo). Make the same checkout the source for the persistent app. Keep its routes in one place and prove both installation paths before retiring either one.

This is a snapshot of the initial public tree. The inherited issue numbers, archive versions and workflow links in that tree do not establish releases or open work here. At kickoff this repository had only main, with no issues, PRs or milestones. The full [baseline CI run](https://github.com/SaberSams/culina/actions/runs/52179208187) passed on the same revision. It tested the exported starter and demo, not a direct persistent deployment.

## Code that can stay in place

The [root manifest](../package.json) builds auth first, then admin, core and db, then kitchen, catalog and costing, then UI and dashboard. Preserve public ESM exports, strict TypeScript, browser restrictions and declarations. All nine source manifests are private. Eight are staged by the legacy release tools. The dashboard is outside that set.

| Workspace and source | Keep for the first migration | Longer-term responsibility |
| --- | --- | --- |
| [core](../packages/core/src/units.ts) | Exact decimal measurement conversions, no peer library | Shared utility. Store canonical quantities independently of display preferences. |
| [auth](../packages/auth/src/index.ts) | Verified identity normalization, active principal lookup, role ceilings | Framework policy. GitHub is the installed provider. Recognizing a Google identity does not provision a kitchen account. |
| [admin](../packages/admin/src/index.ts) | Auth peer, configured features, navigation and guarded dispatch | Framework authorization. Feed a validated registry into the current guards. Keep Node-only boundary tooling out of the browser. |
| [db](../packages/db/src) | Session driver, transaction helper, separate installation and migration exports | Framework persistence. Keep generated SQL in the operator build and the read-only history manifest in the runtime. |
| [kitchen](../packages/kitchen/src) | Core peer, ingredients, movements, barcode and manual counts, suppliers, purchasing, receiving and recipe revisions | Business services. Keep one transaction boundary for writes that span several features. |
| [catalog](../packages/catalog/src/listings.mjs) | Auth peer, draft review, evidence, listing revisions, approved product and market projection | Business module for public menus and events. Only the storefront projection is public. |
| [costing](../packages/costing/src) | Core, catalog, kitchen and React peers, quotes, recipe costs, plans and production batches | Business services. Maintain frozen history and separate calculator presentation. |
| [ui](../packages/ui/src) | Core, kitchen and React controls, optional server module peers, forms and command dispatch | Shared components and server adapters. Keep private service instances behind the server entry. |
| [dashboard](../packages/dashboard/src) | Admin, UI, catalog, costing and React peers, shell, settings validator and Next host | Framework composition. Extend its validated settings and existing module dispatch. |

The [host](../starter/lib/host.ts) already supplies origin verification, fresh session lookup, installation-scoped services, extension policy and post-commit invalidation. The [OAuth callback](../starter/app/auth/callback/route.ts) checks active membership. The [runtime](../starter/lib/runtime.ts) checks installation state on first use and retries after failure. The [demo configuration](../apps/demo/next.config.mjs) excludes connected routes unless explicitly enabled. Preserve these boundaries and the synthetic [reference consumer](../reference/README.md).

## Gaps and migration risks

| Priority | Evidence at baseline | Required change and proof |
| --- | --- | --- |
| Blocker for direct installs | [Starter manifest](../starter/package.json) requires file archives. [Exporter](../scripts/create-starter.mjs) packs all nine while [release verification](../scripts/verify-release.mjs) expects eight. | Use the root lock and test the real resolution of every internal package. Keep archive rewriting confined to export. Build a clean checkout with no registry credentials. |
| Blocker for safe rollout | [Core and module checks](../packages/db/src/module-plan.ts) reject unfamiliar history. Successful startup is cached within a process. A serverless invocation can arrive after routing changes. | Require a fresh, installation-specific check before routing. Prove old and new binary compatibility or drain writes for maintenance. Reverting code alone can fail after DDL. |
| Blocker for owner onboarding | [Operator commands](../starter/scripts/database.ts) expect separate credentials, a numeric owner and explicit location. URL checks compare names and users but cannot prove the same database instance. | Bind operator and runtime to a verified target before writes. Preserve separate restricted roles. Verify ownership out of band, handle interrupted steps and never assign the first visitor. |
| Blocker for editable settings | [Current config](../starter/lib/config.ts) reads environment values, includes sample branding and fixes all seven screens, locale, roles and pack choices. [Storage](../starter/lib/storage.ts) captures settings once. | Persist validated, versioned settings and activation with optimistic revisions, scoped audit and refresh. Cache pools separately from mutable business services. Test two businesses and stale writes. |
| High | IDs and policy appear in dashboard configuration, admin, UI services, application config and DB planning. Catalog, costing and production currently require owner access through the host. | Reconcile through one registry. Retain separate storage dependencies and route permissions. Check direct requests, actions, photos, projection and stale sessions as well as links. |
| High | [Business configuration](business-configuration.md) documents USD calculations, Pacific date rules and one primary writable stock location. Listings cover markets and product variants. | Treat preferences, financial conversion, calendar changes and multi-location transactions separately. Never reinterpret recorded numbers by changing a label. |
| High | [Public shell](../starter/app/public-shell.tsx) and pages encode presentation and navigation. The dashboard accepts limited theme inputs. | Add validated content, assets, hours and themes with safe projection and withdrawal. Do not reuse private recipe photo access as a public media store. |
| Medium | [CI](../.github/workflows/ci.yml) verifies packaged consumers, demo variants, PostgreSQL races and exported apps. Its publication job requires a private repository and manual dispatch. | Add the direct build and two-installation smoke before removing delivery infrastructure. Keep SHA-256-aware checkout. Separate framework identity from the package candidate. |

Inventory, ingredients, counts, suppliers, purchase orders, receiving, recipes, recipe costs, production, catalog pricing and market dates are implemented in varying combinations behind seven screens. Overview metrics are limited. Employee shifts, a reporting suite, ordering, POS, browser installation, general user administration, theme editing and coordinated rollout are future work. No empty modules should appear for them.

## Persistence and recovery constraints

- [SQL generation](../packages/db/generate-sql.mjs) normalizes line endings. The first checksum binds the baseline and 001 with a NUL separator. Migration 002 tightens quantities and 003 captures balance revisions. Old open counts require a recount. Preserve the exact SQL, order and fresh or adopted origin.
- [Initialization](../packages/db/src/migrations.ts) takes transaction-scoped advisory locks and replays the expected schema in a scratch namespace. The [structure comparison](../packages/db/sql/structure.sql) includes core ACLs. Extra tables in a verified namespace can break upgrades. Put settings in a separately managed schema or extend the replay contract first.
- The operations ledger tracks catalog, costing and production storage at version 1 each. Production requires the other two stores. An installed store is distinct from an enabled screen. Verify operations grants separately. Never drop data when switching modules off.
- Preserve [single-client writes](../packages/kitchen/src/transaction.ts), active-owner and stock locks, operation replay, revision checks and audit rows. The host's parallel independent reads do not provide a transactional write session. Use disposable PostgreSQL 17 to test races and ACLs.
- One isolated database per deployment remains the trust boundary. The starter operator selects the fresh lineage. Existing adopted databases require their established preparation path. Rehearse a backup and restore separately, reconcile subsequent writes and verify data before switching traffic. No migration is needed to change the build path.

## Distribution, hosting and documentation

The standard install can stop depending on exported tarballs, token setup, downstream pin adoption and private publication. Preserve archive consumers until direct builds demonstrate parity. Then review retirement of the publish job, dispatch inputs, candidate file, stage, verify, plan and adoption scripts, scoped registry metadata and temporary starter artifacts. Preserve functional tests currently run through those paths before deleting anything.

Use a persistent Next.js Node project separate from the sandbox. The current Vercel validation accepts Production only and requires canonical HTTPS metadata. A preview must never inherit production secrets. Test the actual Git object format, external workspace visibility, pooled connection settings and manual promotion with disposable provider resources before promising automation. Local or CI builds cannot verify provider access.

Revise the README, architecture, contribution rules, roadmap and security policy for the application boundary. Split platform setup from export instructions. Update business configuration, database, Next host, verification and release guides as behavior changes. Preserve historical decisions with context and replace stale issue links. Avoid restaging changed archive documentation under historical versions.

## Incremental order

1. Record the architecture and compatibility gates. Preserve the baseline checks and Apache 2.0 license.
2. Resolve local workspaces, preserve the export, expose direct platform commands and test both builds. Introduce framework version reporting without releasing.
3. Add settings and activation persistence, module dependency validation and server enforcement before owner controls. Follow with public themes and content.
4. Rehearse readiness, operator initialization, verified ownership and interrupted onboarding. Verify provider limitations before automating setup.
5. Stage independent deployments, gate upgrades and promotion, rehearse failure and restore, then qualify a release candidate for explicit approval.
