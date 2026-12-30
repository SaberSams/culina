# Dashboard module registry

The [registry](../packages/admin/src/registry.ts) lists the seven implemented dashboard screens. Each key identifies a service in the [application adapters](../starter/lib/storage.ts) and the last segment of a [dashboard route](../starter/app/admin/%5Bmodule%5D/page.tsx). The table uses the persistent application's default labels and paths.

| Screen | Route | Shared implementation and options | Server commands |
| --- | --- | --- | --- |
| Overview | `/admin/overview` | Reads metrics from services the current account can view. | None |
| Inventory | `/admin/inventory` | Kitchen stock, ingredients, preferred units, barcodes and count sessions. Shares the stock label and kitchen instance with purchasing. | `ingredient`, `movement`, `unit`, `barcode`, `barcodeStatus`, `start`, `scan`, `undo`, `loose`, `finish` |
| Purchasing | `/admin/purchasing` | Kitchen supplier links and preferences, orders, receipts and adjustments. Receipts affect stock. | `supplier`, `supplierStatus`, `link`, `prefer`, `order`, `transition`, `adjust`, `receive` |
| Recipes | `/admin/recipes` | Kitchen cards, ingredients, photos and print previews. Categories need distinct initials. Photo reads have a separate guard at `/admin/recipes/photo`. | `recipe` |
| Costing | `/admin/costing` | Kitchen recipes and ingredients, price history and cost estimates. Price entry requires the optional `recordPrice` adapter. | `price` |
| Production | `/admin/production` | Batch plans, packing, closure and cancellation use catalog products and markets, recipe revisions and cost snapshots. | `batch` |
| Catalog | `/admin/catalog` | One listing store manages products and markets. Validates package sizes and product ID prefix. Approved listings supply the public menu and market schedule. | `draft`, `publish`, `withdraw` |

## Registration and access

Import [the public registry entry](../packages/admin/README.md#module-registry) to inspect frozen metadata. It has no runtime imports or per-installation data. Adding a key requires a matching TypeScript module, service, server handlers and tests. The command index rejects duplicate ownership. There is no runtime plugin loader.

The [settings parser](../starter/lib/business-settings.ts) and [dashboard builder](../packages/dashboard/src/configuration.ts) require unique registered IDs including `overview`. The builder puts overview first, then enabled features, then extensions, preserving the configured order within each group. Hosts can override the base path and labels. On the server, `configureModules` uses the registered option family and checks the methods required by each enabled adapter.

The registry describes the upper bound on access. Each request still needs a verified identity, an active account in the installation, an allowed role and an enabled screen. The `area` policy delegates to [the built-in role rules](../packages/auth/src/index.ts). Owners and managers can read all four built-in areas. Employees can read overview and recipes. Only owners can write, and overview is read-only. The three extensions require an owner and a positive installation decision for each operation. [Command dispatch](../packages/ui/src/module-actions.ts) resolves the target from the command and checks read access, write access and a matching GitHub actor. Keep services, credentials and unfiltered navigation on the server.

## Request policy

The [guard](../packages/admin/src/index.ts) resolves one current installation membership per private operation. The overview uses only authorized links to select metric loaders. A command must pass the same read check as its screen before the write check. Recipe photos require read access to recipes and an active card. Unknown commands and screens fail closed. Membership and command results never enter a shared cache.

Use `moduleActivation` on the saved screen selection. The [storefront](../starter/lib/storage.ts) intersects that result with the public pages in version 1 settings. When catalog is disabled, home offers neither menu nor schedule, both direct URLs return 404 and the public projection performs no listing or kitchen reads. The schedule filters reviewed market events by local end time. The menu checks current recipe and claim evidence before returning eligible approved products. A withdrawn listing stays withdrawn after reactivation. The [public page editor](business-configuration.md#menu-schedule-and-navigation), preview and publication commands also require an active owner and enabled catalog. Page choices cannot grant access to a disabled screen.

## Screens and backing stores

The registry resolves dependencies recursively before an installation selects screens. Every registered key must have one descriptor with the matching store and initializer. A missing or unknown target, repeated ID, repeated edge or cycle rejects the graph, including unreachable branches. Shared prerequisites appear once, before their dependents.

| Enabled screens | Additional stores | Owner operations | Public listings |
| --- | --- | --- | --- |
| Overview | None | Read overview | None |
| Overview and production | Catalog, costing, production | Read overview and plan or update batches | None |
| Overview and catalog | Catalog | Read overview and manage products and markets | Approved, eligible listings only |

For example, a mobile kitchen can keep planning batches for an existing market while its menu and schedule are hidden. Only the production adapter can use the linked market, product and pricing data through that screen. A direct catalog request remains denied. Restoring the catalog screen can make previously approved listings public again. Withdraw an approval separately if it should stay private.

## Storage and upgrades

The operator runs `initialize` for core storage, which includes inventory, purchasing and recipes. `moduleStores` lists additional stores. Production needs catalog and costing storage even if both screens are hidden. This requirement grants no screen, command or public access. The [operator](../starter/scripts/configuration.ts) continues to provision all three additional stores with `initializeModules`, preserving disabled modules and their data.

The [application plan](../starter/lib/configuration.ts) checks the registry against the independent [database planner](../packages/db/src/module-plan.ts). Disagreement fails closed. The database package knows the order required by its SQL and can run independently of admin. Startup uses read-only checks. Importing the registry cannot run an installer.

This change requires no migration, settings conversion or new dependency. Build admin, UI, dashboard and the host from the same revision. Older admin archives lack the registry export. To roll back, restore the previous coordinated build and keep the database and configuration intact.
