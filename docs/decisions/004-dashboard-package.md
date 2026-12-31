# ADR 004 — Shared dashboard composition package

> Historical decision. [ADR 007](007-single-app.md) describes the current installation and distribution model. Links below refer to the earlier revision.

**Historical proposal for Phase 25.1.** Issue and run numbers here refer to the preceding repository.

## Context and decision

Phase 24 completed (#26, #27–#34) with guarded module composition, optional storage
initialization and a self-contained reference host. The dev baseline is merge #42
(`73b46e4bbcacc317136aab764a469619d9988ea5bbd34ca5b10d21986fd949bb`).
The new dashboard workspace is a composition layer, not a rewrite, hosted SaaS or
new source of authorization. Consumers will configure and install the same versioned
package while owning their public sites, session provider, credentials, database and deployment.

The eight-package stable baseline for this work is 0.2.0: the
historical main workflow run 51392816930
at revision `b5fe84fe9684496ff10e011ba9988e84f28aa71bb81cd713217847c2bd53e31e`
completed both verification and publication, including the registry integrity checks.
A direct unauthenticated registry lookup returned HTTP 401, so current package availability
was not independently confirmed from this environment. Consumers must verify each required
exact registry version with read-authorized access. Dev's candidate pin remains 0.2.0-rc.1;
workspace manifests intentionally use the private 0.1.0-rc.1 placeholder.
The dashboard scaffold is not included in the current release set.

## Dependency direction

```text
host (framework, provider, routes, connection factories, deployment)
  |-- dashboard root -> ui root -> React
  |-- dashboard/server -> ui/modules -> admin -> auth
  |                              |----> kitchen -> core
  |                              |----> costing -> core, kitchen, catalog
  |                              |----> catalog -> auth
  |-- db (session adapters, installation checks, operator migrations)
```

The dashboard declares UI, admin, catalog and costing as explicit exact Culina peers
(the latter two are optional for standalone UI but required by its server composition);
React and React DOM use their existing 19.x peer ranges. Core, kitchen and auth remain
required through their existing peer relationships. The host supplies db separately
for installation/runtime storage; it is not imported by the facade. The ordinary
dashboard root has only the UI root as a runtime dependency. None of the eight existing
packages may import dashboard, and the dashboard imports documented public paths only.

| Boundary | Responsibility in Phase 25.1 |
| --- | --- |
| Dashboard root | Re-export existing shell presentation and type-only module/action contracts. No server handlers. |
| Dashboard /server | Re-export existing guarded module composition and types. Browser export condition is blocked. |
| Admin and auth | Existing configuration, active principal lookup, built-in and extension policy. No duplicate guard. |
| UI /modules and workflows | Existing screen composition and command validation/dispatch; client controls receive authorized data and a host-bound action. |
| Kitchen, catalog, costing, db | Existing persistence, projections, calculations and transaction constraints. |
| Consumer/starter (later) | Framework routes, session verification, trusted installation selection, scoped services, migration operations, configuration and deployment. |

The public facade entries and exported symbols are described in the
[dashboard README](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/packages/dashboard/README.md). CSS remains in UI.
No framework-specific routes, database credentials, branding defaults, module flags
or business identifiers are embedded here. Server composition is intended for Node hosts;
Next.js route/server-action adapters and framework builds are Phase 25.5, not a
capability validated by the scaffold.

## Typed host contracts

Reuse the Phase 24 types rather than invent a parallel adapter protocol.

| Concern | Existing contract re-exported or used |
| --- | --- |
| Verified session | `ModuleHost<R>.verifiedIdentity(request)` resolves provider/subject or null from a host-verified session. The host builds R on the server. |
| Trusted installation | `ModuleHost<R>.withInstallation(request, work)` selects one known installation and passes a scoped configuration, account lookup, extension policy and services. All services and the lookup must target the same database. |
| Actor | Admin's `withDashboard` resolves the active principal afresh, then enforces the allowlist and module/operation policy. Kitchen and submitted module writes retain the matching active GitHub owner requirement. |
| Domain/runtime adapters | `ModuleServices` provides overview metrics and typed kitchen, costing, production and listing services for enabled modules. Use db public runtime and installation entries and documented driver contracts; the facade neither connects nor opens transactions. |
| Routing | `DashboardConfig`, `DashboardRoutes.href`, and `configureModules` register canonical paths, validate enabled services and bind host navigation. The host maps requests to a fixed registered module. |
| Mutations | `Command`, `Dispatch`, `ActionResult`, `submitModule` use the established server command envelope. Host binds an action that derives current request/session, never a caller-supplied actor or installation. |
| Read/cache boundary | `renderModule`, `recipePhoto`, and `DashboardRoutes.invalidate` enforce authorized reads and invalidate affected views after commit. Do not replay committed writes on invalidation failure. |

The public root contains presentation and type-only action contracts, not a transport.
The server subpath is blocked under the browser export condition. That is an additional
guardrail, not a substitute for framework-level separation or authorization. Keep private
data, connection factories, lookup and privileged migration credentials behind the host
boundary. Never serialize ModuleHost or ModuleServices. An authorized private view may
contain recipe or cost details; public websites consume reviewed catalog projections only.

Before wiring production traffic, validate configuration and adapters with
`configureModules`, confirm schemas with `checkInstallation`, and deny unknown or
disabled modules, missing/revoked sessions and ambiguous installation selection.
The reference host is development-only: its synthetic session, in-memory database,
single serialized request model and fixed actor are not reusable production adapters.
See [ADR 003](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/docs/decisions/003-dashboard-contract.md) and the [security policy](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/SECURITY.md)
for the full request lifecycle, roles and data boundaries.

## Domain audit and subsequent work

The UI server modules implement seven screens (overview, inventory, purchasing,
recipes, costing, production and catalog) and a finite existing command set. The
dashboard facade exposes these as-is. Subsequent issues should compose or extend the
domain packages without duplicating their services.

| Requirement | Existing capability | Gap or limitation to review |
| --- | --- | --- |
| Inventory and purchasing | Kitchen ingredients, movements, barcode counts, suppliers, orders, receipts; UI screen and command adapters | Validate the desired operator workflows in #47, keep existing UUID/retry and quantity constraints. |
| Recipes | Kitchen card revision, recipe scaling and print-oriented UI primitives; private photo reader | Adapt presentation and scaling/print controls without adding a second recipe store. |
| Cost and production | Costing estimates, margin, quotes, price history, planning and production schemas | Preserve incomplete estimates, explicit yield/dimension and whole-piece packing constraints. Some date and currency behavior is still Pacific/USD. |
| Menu pricing | Catalog product variants with integer cents, review and publication; costing estimates and margins | Current prices are manually entered for configured variants. No automatic margin-to-price update workflow or generalized menu pricing policy; do not treat estimated costs as approved prices. Audit in #47. |
| Scheduling | Catalog market/event entries with a single date and same-day opening/closing hours; reviewed public storefront projection | Not employee shift scheduling, recurring events or multi-day scheduling. Those require dedicated domain, storage and permission design if requested. |
| Host routing | Canonical registered module paths in the newer module renderer | Older individual UI binders may use /admin; verify alternative mount paths before promising all legacy routes are configurable. |
| Production security | Existing verified identity, per-installation scope and guarded operations | Real framework session verification, origin/CSRF and cache isolation, request lifetime and deployment are still host obligations; #49 supplies/rehearses production adapters. |

## Development installation and release transition

Build the ninth workspace after UI. The root typecheck emits UI declarations before
checking the dashboard against public entry points. The package check installs nine local
tarballs outside the workspace, typechecks an adapter fixture, tests scoped rendering and
denial, and checks that the browser bundle cannot resolve the server entry. These are
scaffold tests, not proof of production host security.

The current staged release remains the original eight packages until #51. The reference
script explicitly packs that release set (instead of all workspaces) so adding a private
workspace does not break a historical release check. No current release pin, archives,
publication workflow, or legacy package manifest is changed. Before accepting a nine-package
release, review these exact surfaces:

| Surface | Follow-up at #51 |
| --- | --- |
| Root build/typecheck/package/check; workspace lock | Scaffold already included; extend checks for complete dashboard and starter. |
| `scripts/verify-release.mjs` | Version-aware allowed package sets; historical 8-package archives remain verifiable and future 9-package manifests require all names. |
| `scripts/stage-release.mjs` | Stage dashboard for a newly selected release only; synchronize peers, enforce allowlist and integrity, update count/message. |
| `scripts/release-policy.mjs`, `scripts/plan-release.mjs`, `release-candidate.txt` | Select a new reviewed release series; update target/version policy and tests. Never overwrite 0.2.0 or its candidate. |
| `scripts/adopt-release.mjs` | Currently assumes 8 Culina dependencies. Support verified legacy/current release sets, grouped exact pins and compatible peer subsets; preserve failure rollback. |
| `scripts/reference.mjs`, `reference/installation.mjs`, `reference/README.md` | Keep historical rehearsal independent; make any new dashboard consumer explicitly install the ninth archive and use the generic starter when ready. |
| `tests/release.test.mjs`, `scripts/check-*-package.mjs`, `reference/upgrade.mjs` | Verify both release sets; add build/bundle/security/migration regressions and negative checks for mixed versions. |
| `.github/workflows/ci.yml` | Publish job currently validates exactly 8 artifacts. Update the gate with version-aware package set validation and test both staged installs. Keep explicit manual publish authorization and separate promotion. |
| `docs/releases.md`, release notes, API, package READMEs | Document install, exact peer versions, registry access, compatibility/rollback and approved release availability; update references only for a new release. |

Installation for new consumers should use the complete verified release set initially
and commit exact dependencies plus lockfile; optional subset support must be explicitly
verified. The staged archives are immutable; a release that changes the contents or
package set gets a new reviewed version, not a republish of an existing version.
The scaffold changes no database schema or existing entry point. A host can continue
using eight released packages, or revert only its optional dashboard wiring without a
database rollback. Future changes that add persistent features require independent backup,
migration rehearsal and rollback planning.

## Review gates

- Existing package APIs, staged eight-package release path, reference demo and tests remain supported.
- The ninth package stays private and standalone, with no risk of publishing as part of the current candidate.
- Both synthetic installation fixtures use the same guarded APIs; unauthenticated/disabled actions do not reach database methods.
- Types resolve and browser entry bundles using the packed package; browser import of server entry fails.
- Responsive UI composition (#46), feature integrations (#47), configurable branding (#48),
  production host integration (#49), deployable starter (#50) and release readiness (#51)
  are separate review milestones.


## Phase 25.2 — Shell composition

The next milestone adds `DashboardShell`, `DashboardPanel`, `DashboardOverview` and
`DashboardPageState` to the public presentation entry, with an additive scoped
`/shell.css` export. It wraps the existing UI Dashboard, AdminTheme, Metrics and
DashboardState rather than altering the eight-package release. Existing `renderModule`
and shell exports retain their behavior; Phase 25.3 will integrate operational
screens into the new composition. The host imports base UI styles before shell CSS.

The server-only `renderDashboardPage` executes a typed read callback inside
`withDashboard` for an existing registered module. `renderDashboardOverview` requests
summary metrics and per-module metrics only for authorized destinations. Both use
the resolved brand, theme and active route; navigation permissions are not a browser
policy. Only selected markup/view data should leave the callback. The write hint is
not an authorization decision for a mutation, and all writes continue to use the
authorized command boundary. Denied routes return null; an authorized callback
returning null yields a generic missing state, and read failures render safe error
feedback. Session/lookup/configuration failures outside the scope still propagate
and the host must fail closed.

The nine-archive check now compiles the new public contract, verifies bundle and
stylesheet exports, renders two fictional shell profiles with different role/module
visibility and exercises seven read-only routes in a loopback fixture. With
`CULINA_CHROME` selected, it checks desktop/tablet/phone layout, contrast, active
navigation, keyboard focus and skip-link behavior. These are shell acceptance
checks, not complete framework or operational-module certification.

The new archive also contains `shell.css`; #51 must add this explicit file to the
future ninth-package staging allowlist. No changes to current release staging,
migrations, host credentials, or published versions are required.


## Phase 25.3 — Operational composition

`renderDashboardModule` uses the grouped overview helper or the existing authorized
UI module renderer with an optional presentation callback. The callback receives
only the resolved frame and safe rendered content, not the principal or service.
Legacy callers retain the default module shell and error behavior. The new shell
uses the same read permission and command boundaries, not nested guards or
duplicated domain rules. The recipe print stylesheet hides dashboard chrome while
retaining the reader's existing card size, preview and overflow behavior.

Market/event listings are public schedules; employee roster scheduling is a
separate scope review #58. Menu prices
require explicit approval of the exact listing revision; cost and price scenarios
remain estimates requiring confirmed yields and input prices. Read-only employee
recipe detail retains its original scope. The packed nine-package reference tests
exercise two fictional profiles with the composed shell; the default reference and
staged upgrade continue to verify eight-package consumers.

The additive UI API changes that workspace's artifact, so the later coordinated
dashboard release must select a new version and preserve immutable prior archives.
No SQL, release pin, package publication, production adapter or downstream app
changes are part of this milestone.


## Phase 25.4 — Declarative installation configuration

The private dashboard's `configureBusinessDashboard` creates immutable, validated
admin configuration and route adapters from an allowlisted settings object. Reuse
`configureModules` and the existing principal/role/extension guard, not a separate
authorization policy. The optional normalized admin presentation frame lets branding
and view preferences flow from the same authorized installation as the rendered data.
Credentials and installation/account selection are separate trusted host concerns.
The configuration never enables storage-related screens implicitly; installation
planning continues to handle storage dependencies separately.

The opt-in nine-package reference uses a full fictional food truck and a reduced
fictional bakery with independent disposable databases, distinct routes, logos, theme,
locale, time zone, unit and print settings. Legacy eight-package reference remains
independent. Validate both profiles, negative configurations and caller attempts to
override flags/tenant/roles. This is not a production auth or deployment adapter;
#49 remains the production host milestone. The additive admin/UI changes alter
archived bytes; coordinate a new release version in #51, never republish the pin.
