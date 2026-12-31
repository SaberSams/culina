# ADR 003 — Dashboard integration contract

> Historical decision. [ADR 007](007-single-app.md) describes the current installation and distribution model. Links below refer to the earlier revision.

**Historical proposal.** Issue numbers here refer to the preceding repository.

An installation should be able to turn on inventory without providing a product store or production schema. A recipe reader should work for an employee without exposing prices or permitting edits. These two cases drive the separation between module registration, authorization and rendering.

This change adds compile-time contracts to the admin entry point. The integration rules below describe the proposed host behavior. The existing runtime still requires application wiring. No screen, route or permission is enabled by importing a type.

## Composition and ownership

Keep the [eight-package dependency graph](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/ARCHITECTURE.md#package-boundaries). The host composes public entries at its server boundary. Admin only needs auth as a peer. Its generic Services parameter lets a host provide selected domain operations without introducing database, React or framework dependencies into admin. Keep Culina peers on the same release and supply React 19 for UI and costing. A disabled screen does not remove an installed package's peer requirements.

| Screen     | Existing building blocks                                                                                                     | Integration work                                                                             |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Overview   | UI AdminTheme, Dashboard and Metrics                                                                                         | Host supplies links, current path, actions and authorized summaries                          |
| Inventory  | Kitchen ingredient, movement and count methods, UI catalog, inventory-client, barcode-catalog, start-client and count-client | Bind forms to owner actions, preserve operation and scan UUIDs on retries                    |
| Recipes    | Kitchen cards, photos and scaling, UI editor, lines and forms                                                                | Authorize private photo requests and filter read-only data. Reader and picker are internal   |
| Purchasing | Kitchen suppliers, orders and receipts, UI supplier-client, order-form, order-transitions, receive-form and adjustment-form  | Bind supplier links, transitions, receiving and corrections to the selected installation     |
| Costing    | Core units, costing estimate, margin, calculator, planning and prices                                                        | Supply private cards, validated quotes and any price store                                   |
| Production | Costing production and frozen costs                                                                                          | Supply the production schema, package sizes and transition handlers                          |
| Catalog    | Catalog approve, reviewStatement, publish and listings                                                                       | Supply listing storage, owner review and public projection. UI bindCatalog edits ingredients |

Existing UI controls provide form and table primitives. Preserve individual binder signatures. For example, bindCatalog expects a changeIngredient callback returning id and error, while FormAction uses state and FormData and resolves to ok and message. Keep privileged domain services outside React props. The existing admin boundaries subpath is for Node-based source audits.

## Configuration and enablement

The [admin declarations](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/packages/admin/src/index.ts) define three integration concerns.

1. DashboardConfig.admin accepts existing Settings with a narrower Feature list. Pass only that member to configureAdmin. Preserve the existing name, hex colors, role allowlist and ordered navigation. Overview is readable for allowed roles and needs its own link. Inventory, recipes and purchasing require explicit feature entries.
2. DashboardConfig.extensions registers optional costing, production and catalog destinations by key. An omitted key disables that module. Require an explicit owner decision for each operation. Never pass an extension to configureAdmin or grant access through a neighboring built-in area.
3. DashboardRoutes and DashboardHost bind the host router and request-scoped services. Choose a Services type containing only the operations the installation supplies. The [packed consumer fixture](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/tests/fixtures/dashboard-contract.mts) demonstrates an authorized costing read.

At startup, validate configuration from external data even when the application uses TypeScript. Reject unknown keys, duplicate destinations, blank labels, unsafe URLs and enabled modules missing required adapters. Match registered links to router destinations. Keep disabled modules out of navigation and reject direct requests before invoking a handler. Do not automatically enable other screens to obtain data. For example, a purchasing handler may resolve an ingredient internally without granting inventory access. Omit links to disabled destinations. Treat settings and user management as host responsibilities pending a separate policy decision.

## Request lifecycle

1. Route a registered server endpoint to a fixed module and operation. Resolve resource IDs separately and encode them as path or query values. DashboardRoutes.href returns an internal application path. Keep the route table scoped to the installation.
2. Obtain provider and subject from verifiedIdentity using a verified host session. Reject missing or expired sessions. Use withInstallation to bind trusted configuration, account lookup and services to the same database for the duration of the callback. Reject an unknown installation. Never select a connection from a submitted business ID alone.
3. Call resolvePrincipal with the scoped lookup on every request. Deny missing or inactive accounts and roles outside the configuration. Fail closed on lookup or adapter errors. For built-ins, check allows with an explicit read or write operation. For extensions, require registration, owner role and a successful authorizeExtension decision. Apply the same checks to actions, downloads and navigation. Filter overview metrics individually.
4. For kitchen writes, additionally require a verified GitHub owner whose actor ID matches the subject. Use the existing ownerAccess guard for built-in owner routes with an active-only lookup. Other provider namespaces do not grant kitchen write access. Pass the verified actor to the domain method and retain its database checks.
5. Validate input, invoke the scoped operation and return a minimal display model. Keep raw errors private. After commit, await routes.invalidate for affected modules and any changed public projection. If invalidation fails, refresh or retry invalidation separately. Avoid repeating the committed write.

The host maps session failures to sign-in, denied or disabled requests to an access error, and temporary lookup failures to an unavailable response. A stale revision requires reloading current state. A missing resource should only be disclosed after authorization.

## Database adapter

Use one dedicated PostgreSQL database per installation. The stock location is a write constraint within it. Bind both KitchenSettings.db factories to that same target. Supply a parameterized SQL tag with query and transactional batching for reads, and a fresh pool with a leased client for transactional writes. Keep cleanup and transaction ownership in kitchen. The withInstallation callback scopes dependencies and does not start a transaction.

Use the db root Session/Database adapters for their documented query and transaction contracts. Keep initialization, provisioning and application migrations in an operator process using the migrations subpath. Catalog, price and production storage require host schemas. Never initialize a missing schema from a request. See [database](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/docs/database.md) and [transaction behavior](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/docs/transaction-hardening.md).

## Assumptions and follow-up decisions

| Current constraint                                                                                                  | Proposed direction                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Planning interprets certain historical recipe IDs, ambiguous ounces, assembly and beverage categories               | Move interpretation to explicit input mappings. Report unresolved measurements and test legacy parity before retiring defaults  |
| Production uses a Pacific calendar day. Estimates use USD and the catalog defaults to Pacific time                  | Document time-zone boundaries and pass explicit settings where supported. Keep USD until currency semantics are reviewed        |
| Existing editor, count, catalog and order links embed /admin paths. invalidateViews targets /admin and optionally / | Retain compatible paths until binders accept routing adapters. Test a second mount path before claiming arbitrary routing works |
| Recipe numbering reserves 00–99 per category initial. Inventory supports one writable location                      | Validate configuration against existing limits. Changes to numbering or location policy require a separate migration design     |

## Compatibility and review

Existing Settings, configureAdmin, permits, ownerAccess, UI binders and package export maps remain unchanged. The new type names are available from a build containing this change. Consumers pinned to v0.1.0 can keep their current integration. Adopt the types when upgrading, then wire each module independently. Reverting the type imports and host wiring restores the prior integration without a schema change.

The packed admin check compiles a strict consumer against installed archives, including negative cases for unsupported features and permissions. Before enabling screens, exercise two synthetic installations with different modules, a revoked owner, an employee recipe read, a disabled direct action, an unavailable lookup and a failed post-commit refresh. Verify denied requests never reach domain services. Record approval or revisions to this proposal in the review PR.
