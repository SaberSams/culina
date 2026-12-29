# API reference

This reference describes the v0.2.0 API and identifies unreleased additions. Each package's export map and generated TypeScript declarations are the definitive contract. Import only public entries, never internal source or distribution paths. The package READMEs provide usage, configuration and runtime restrictions.

The [dashboard proposal](decisions/003-dashboard-contract.md) defines the integration contracts. Culina 0.2.0 adds [configureDashboard and withDashboard](../packages/admin/README.md#dashboard-integration) for validation and server dispatch, plus [UI states and accessible controls](../packages/ui/README.md). Existing v0.1.0 consumers can continue using Settings. See the [release compatibility and upgrade notes](release-0.2.0.md).

## Packages and dependencies

The scope is `@sabersams/culina-`. Culina peers must use the same exact released version.

| Package | Required peers                   | Reference                                         |
| ------- | -------------------------------- | ------------------------------------------------- |
| core    | None                             | [Unit API](../packages/core/README.md)            |
| auth    | None                             | [Identity API](../packages/auth/README.md)        |
| admin   | auth                             | [Administration API](../packages/admin/README.md) |
| db      | None                             | [Database API](../packages/db/README.md)          |
| catalog | auth                             | [Publication API](../packages/catalog/README.md)  |
| kitchen | core                             | [Kitchen API](../packages/kitchen/README.md)      |
| costing | core, catalog, kitchen, React 19 | [Costing API](../packages/costing/README.md)      |
| ui      | core, kitchen, React 19 (additional optional peers for modules) | [UI API](../packages/ui/README.md)                |

The private [dashboard workspace](../packages/dashboard/README.md) provides an unreleased composition facade and responsive shell, not new domain or permission APIs. Its root exports `DashboardShell`, `DashboardPanel`, `DashboardOverview`, `DashboardPageState`, existing UI primitives and type-only commands. Load UI dashboard CSS before the dashboard `/shell.css` export. The `/server` subpath re-exports existing module APIs and adds `renderDashboardModule(host, request, module, dispatch, query)`, `renderDashboardOverview(host, request)` and `renderDashboardPage(host, request, module, read)`. The server-only `configureBusinessDashboard(settings, services, invalidate)` generates immutable validated configuration, routes and registered modules using the existing admin/UI validators. The settings type is `BusinessDashboardSettings`; its runtime input is unknown and strictly allowlisted. See [declarative setup](../packages/dashboard/README.md#declarative-setup). All render helpers perform a fresh scoped read authorization check; null means denied or unregistered. The operational module helper reuses existing UI views, with `ModuleQuery` for scalar query values and `submitModule` with command-specific input checks for writes. A null custom read result becomes a not-found state inside the authorized shell. Read failures inside that scope become safe error states; pre-authorization failures propagate and must fail closed at the host boundary. See [ADR 004](decisions/004-dashboard-package.md) for package boundaries and release status.

## Identity and administration

The [admin registry entry](../packages/admin/README.md#module-registry) exposes static metadata, selection validation, route generation and command ownership. `resolveModuleDependencies(entries)` checks a complete set of descriptors and returns each screen's ordered storage requirements. `moduleStores(selection)` combines the selected requirements without changing activation. See the [module map](module-registry.md) for the services and server checks behind each screen.

- `identity(provider, subject)` returns an immutable identity or null for invalid claims. GitHub subjects must be positive decimal strings; Google subjects are nonempty strings without whitespace.
- `resolvePrincipal(provider, subject, lookup)` returns a promise of an immutable principal or null. Lookup receives the validated identity; rejected lookups propagate. The caller denies access on rejection.
- `permits(role, area, operation)` returns a boolean. See [role policy](../SECURITY.md#role-policy).
- `configureAdmin(settings)` returns an immutable configuration with `allows(role, area, operation = "read")` and `navigation(role)`. Invalid brand, feature or navigation settings throw.
- `moduleActivation(selection)` from `@sabersams/culina-admin/registry` validates the screen selection and returns `enabled(id)` and the boolean `publicCatalog`. Storage dependencies cannot enable a route.
- [`createNextDashboardHost(options)`](next-host.md) exposes `canEnter()` for an overview access check, `overviewPath`, `page`, `action` and `photo`. Authorize each call independently. Pass complete URL search parameters to `photo`.
- `ownerAccess(provider, subject, area, operation, config, lookup)` returns a promise with status `ok`, `denied`, `disabled` or `unavailable`. Only ok includes the verified actor and configuration.
- `scalar(form, name)` returns a trimmed single string or an empty string. `actionMessage(error, known, fallback)` returns the selected error message or fallback. `invalidateViews(revalidate, publicChanged = false)` calls the host invalidator for /admin and optionally /; use it only after commit.

## Database

| Function                         | Result                                                               |
| -------------------------------- | -------------------------------------------------------------------- |
| dedicatedClient(session)         | Database transaction adapter for one exclusive lease                 |
| withDatabase(pool, work)         | Promise of callback result; retires lease and pool                   |
| inventoryAt(session, locationId) | Promise of InventoryRow array, decimal quantities as strings or null |
| initialize(db, setup?)           | Promise of installed, upgraded or unchanged                          |
| provision(db, config)            | Promise of created or unchanged                                      |
| migrationManifest(sources)       | Ordered version/name/SQL/checksum records                            |
| migrateApplication(db, options)  | Promise of pending/applied migration file names                      |

The last four functions and `initializeModules(db, config)` are available only from `/migrations`. The module installer returns the applied names. The read-only `/installation` entry provides `installationPlan(config)` for synchronous validation and `checkInstallation(session, config)` for asynchronous startup checks. Use the exported `InstallationError.state` on caught installation errors to distinguish `partial`, `drifted` and `incompatible`. Driver and input errors remain separate. See [startup configuration](business-configuration.md#server-startup). Failures reject; do not retry ambiguous commits until the ledger or persisted state is checked. Details: [database package](../packages/db/README.md).

The operator-only `provision` accepts optional `deferOwner: true` for [verified first sign-in](platform.md#configure-an-installation). It validates the same bootstrap inputs and reserves stock without inserting an account. This mode rejects an existing account or location. Resume through the platform checkpoint. Omitting the flag keeps the existing provision-and-retry behavior.

## Kitchen factory

`createKitchen(settings: KitchenSettings)` validates configuration synchronously and returns a frozen object of asynchronous operations plus a destination-aware order validator. All identifiers below are strings except flags, revisions and the specified mode. Actor means the verified active owner's GitHub subject, not a client-supplied ID. Read methods do not authenticate callers.

### Ingredients and inventory

| Method                                   | Resolved result                      |
| ---------------------------------------- | ------------------------------------ |
| listIngredients(includeSuppliers = true) | IngredientRow[]                      |
| saveIngredient(form: FormData, actor)    | Saved ingredient identifier          |
| inventoryDetails()                       | balances and history arrays          |
| recordMovement(input)                    | void; atomic movement or exact retry |

Movement input includes ingredient, kind, quantity, unit, reason, actor and operation UUID. See [inventory](inventory.md) for quantity and retry rules.

### Barcode and physical counts

| Method                                                         | Resolved result                                  |
| -------------------------------------------------------------- | ------------------------------------------------ |
| barcodeCatalog()                                               | products and ingredients arrays                  |
| listCountSessions()                                            | CountSession[] (up to 50)                        |
| readCountSession(id)                                           | CountDetail or null                              |
| createCountSession(actor, notes)                               | Session UUID                                     |
| registerBarcode(pkg, actor)                                    | void                                             |
| setBarcodeActive(code, active, actor)                          | void                                             |
| scanContainer(sessionId, scanId, barcode, actor)               | name, quantity, unit, duplicate                  |
| undoScan(sessionId, scanId, actor)                             | void                                             |
| saveLooseCount(sessionId, ingredientId, quantity, unit, actor) | void                                             |
| closeCount(sessionId, actor, mode)                             | Number of applied ingredients (0 when cancelled) |

The package registration object contains barcode, ingredient_id, name, package_quantity and package_unit. Mode is complete or cancel. Count changes require the open session's owner. Use the same scan ID only for a retry of the same scan; an undo is not a new scan.

### Purchasing and suppliers

| Method                                            | Result                              |
| ------------------------------------------------- | ----------------------------------- |
| purchaseOrderOptions()                            | OrderOptions                        |
| purchaseOrderList()                               | OrderSummary[] (up to 200)          |
| purchaseOrderDetail(id)                           | OrderDetail or null                 |
| validateOrder(raw)                                | Validated OrderDraft (synchronous)  |
| writePurchaseOrder({ id?, draft, actor })         | Order UUID                          |
| changePurchaseOrderStatus(id, target, actor)      | void; target submitted or cancelled |
| receiveOrder(input)                               | void                                |
| adjustDelivery(input: Adjustment)                 | void                                |
| purchasingReport()                                | Costs, reorders and receipts        |
| supplierDirectory()                               | suppliers and ingredients           |
| upsertSupplier(actor, id, values)                 | Returned rows                       |
| activateSupplier(actor, id, active)               | Returned rows                       |
| linkSupplier(actor, supplier, ingredient, sku)    | Returned rows                       |
| clearPreferredSupplier(actor, ingredient)         | Returned rows                       |
| preferSupplier(actor, ingredient, id)             | Returned rows                       |
| updatePreferredUnit(actor, ingredient, preferred) | void                                |

Receive input contains id, receipt UUID, actor, reference, notes and lines (id, quantity, price or null). Supplier values contain name, contact_name, email, phone, website, delivery_notes and notes. Clearing a preference returns the deleted ingredient ID in a row. Check returned rows on guarded supplier writes; an empty array does not prove a mutation happened.

The Purchasing order detail shows receipt history to authorized readers. Owners can reverse an active receipt or close the remainder of a partially received order. The dashboard `adjust` command requires `order_id`, `event_id`, a nonblank `reason` of at most 500 characters and `confirm=yes`. Send `action=reverse` with `receipt_id` or `action=close` without one. Reload and review the order after a conflict.

The kitchen takes `adjustDelivery({ id, actor, receipt, reason, expectedEventId })`. A receipt UUID reverses the recorded quantities and excludes that receipt from reports. Passing `null` closes the remaining quantity without changing stock. Reversing a receipt on a closed order leaves it closed. The dashboard passes `purchaseOrderDetail(id).events[0]?.id ?? "0"` as `expectedEventId` to reject changes since the review under the order lock. This field is optional for existing direct callers.

### Recipes

| Method                          | Resolved result                                                         |
| ------------------------------- | ----------------------------------------------------------------------- |
| listCards()                     | Card[]                                                                  |
| readPhoto(id)                   | Active card bytes or SQL null. Missing and archived cards return undefined. |
| saveCard(change: Change, actor) | Saved Card                                                              |

Change carries intent (create/edit/archive/restore), id, revision, body and optional photo. Keep the returned ID separate from the human-readable reference; use the current revision when editing. Nested recipes and ingredients must exist and satisfy archive and graph rules.

### Errors

Ingredient and recipe operations expose `IngredientError` and `RecipeError`; other validation, authorization and state conflicts can reject with ordinary Error or database errors. There is no HTTP status scheme. The host maps permitted domain errors to safe messages, handles unknown errors privately, and does not automatically replay every failed write. See [transactions](transaction-hardening.md).

## Publication and costing

- `approve(product)` returns an Approval; it does not persist or authorize the reviewer. `reviewStatement(product, approval, statement, evidence)` returns an updated Approval. Invalid review inputs throw. `publish(records, evidence?)` returns Listing[]; stale or unapproved content is withheld, while malformed visible approved records or duplicate public listing IDs can throw.
- `storefront(rows, source, now?, timeZone?)` from the catalog listings entry returns approved products with active recipe cards and reviewed markets in chronological order. Provide current evidence and the installation time zone. Markets expire at their first local closing minute, including when clocks move back. The [public page settings](business-configuration.md#menu-schedule-and-navigation) sort products and select dates after these checks.
- `estimate(cards, quotes, id, asOf, runs = 1)` returns Estimate (cents or null, issues, parts, perPiece or null, asOf). Invalid dates and run counts can throw. An incomplete estimate is not zero cost.
- `margin(batchCents, yieldPieces, units, revenue, extras = 0)` returns cost, profit and percent (null when revenue is zero), or null when cost is unknown. Cents must be nonnegative safe integers; yields and counts must be supported whole numbers. Invalid inputs throw.
- `createPlanner(data, config)` returns expand, cost, forecast and convert functions for the legacy planning input shape. See [configuration and migration](../packages/costing/README.md#planning-configuration).
- `priceBook(run, schema)` returns history and record operations; `production(run, schema, packSizes)` returns list, create and advance operations. They are host-schema adapters, not tables installed by the core migration.

### Catalog and production storage

Bind both adapters to the same installation and trusted operations schema. Supply a parameterized `run(text, values)` returning rows. Authorize reads and writes before calling the adapters. Keep private snapshots server-side.

- The managed installer or host supplies `listings` with revisioned market and product drafts, approval, visibility and audit fields. Editing a draft clears approval and visibility. Product recipe IDs reference active recipe cards. Use the same allowed package sizes for product validation and production.
- Production reads market, product and recipe revisions, public recipe cards and ingredient records, and the operations schema's `ingredient_prices`. It stores the plan and frozen USD costs for the Pacific calendar day in `production`. The schema must default new rows to `planned`. Owner-guarded state changes permit packing then closing, or cancellation before packing. Preserve existing snapshots when settings change.
- These contracts still require market and product listings and whole-piece packaging. A custom workflow needs a host adapter. Planner overrides are inputs to pure calculations and require no storage changes.

## React

The optional [dashboard modules entry](../packages/ui/README.md#dashboard-modules) adds renderModule, submitModule and recipePhoto on the server. Commands require a matching GitHub actor and current read and write access to the module. See [dashboard integration](../SECURITY.md#dashboard-integration) for route and data handling. Install the matching admin, auth, catalog and costing peers and React DOM 19 for this entry. The UI entry points render components or bind host-supplied callbacks. For form actions, use the exported `FormAction` contract `(state, form) => Promise<Result>`, where Result contains ok and message. Form callbacks require server authorization. See [UI entry points](../packages/ui/README.md#public-entry-points) for the full list and the declaration files for individual binder props.

Fresh installation setup accepts optional `runtimeRole` (a distinct restricted PostgreSQL login) for verified core runtime grants. See [database runtime role policy](database.md#optional-fresh-runtime-role-policy). The default fresh setup and existing adoption behavior are unchanged.
