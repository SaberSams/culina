# Culina admin

configureAdmin accepts name, accent and sidebar hex colors, allowed roles, a feature allowlist and ordered internal navigation items with areas. Overview access is enabled for authorized roles; its link must be explicitly configured. Inventory, recipes and purchasing must be explicitly enabled.

Use navigation(role) for links and allows(role, area, operation) at each server boundary. An action must pass write explicitly. Only trust a role resolved from the business database. Keep this configuration on the server.

## API

`configureAdmin` validates configuration and returns `allows(role, area, operation)` and `navigation(role)`. Navigation filters configured destinations; include an overview destination explicitly. `ownerAccess` is a GitHub-specific server guard and must receive a lookup that returns only an active account. Handle denied, disabled and unavailable results without performing the operation.

`scalar` parses a single string form field; `actionMessage` exposes only selected domain errors; `invalidateViews` calls the supplied route invalidator for the admin layout and optionally the public root. The Node-only `@sabersams/culina-admin/boundaries` entry exposes `auditSource` and `auditHost` for optional integration checks. These source audits detect selected prohibited patterns; they are not a security scanner or runtime isolation mechanism.

```js
import { configureAdmin } from "@sabersams/culina-admin";

const admin = configureAdmin({
  name: "Example Kitchen",
  accent: "#123456",
  sidebar: "#234567",
  roles: ["owner"],
  features: ["inventory"],
  navigation: [{ area: "inventory", label: "Stock", href: "/stock" }],
});

console.log(admin.allows("owner", "inventory", "write")); // true
console.log(admin.allows("owner", "recipes", "write")); // false
```

## Module registry

The browser-safe `@sabersams/culina-admin/registry` entry exports immutable `moduleIds` and `moduleRegistry`, the `isModule` and `isExtension` guards and the helpers below. It also exports the `DashboardModule`, `DashboardExtension` and `ModuleCommand` types. See the [service and command map](../../docs/module-registry.md). Metadata alone grants no access.

```js
import {
  enabledModules,
  moduleActivation,
  moduleForCommand,
  modulePath,
  moduleRegistry,
  moduleStores,
  resolveModuleDependencies,
} from "@sabersams/culina-admin/registry";

const screens = enabledModules(["overview", "production"]);
console.log(moduleActivation(screens).publicCatalog); // false
console.log(modulePath("production")); // /admin/production
console.log(moduleForCommand("batch")); // production
console.log(moduleStores(screens).join(", ")); // catalog, costing, production
const stores = resolveModuleDependencies(Object.entries(moduleRegistry));
console.log(stores.costing.join(", ")); // costing
```

`enabledModules` throws on unknown or duplicate IDs and requires overview. It preserves the supplied order. `modulePath` accepts an optional second argument for a canonical internal base path. `moduleForCommand` returns `undefined` for unknown commands. `moduleStores` omits the always-required core and leaves the screen selection unchanged.

`resolveModuleDependencies(entries)` validates storage declarations for the complete set of supported modules and returns a frozen list of transitive stores per screen. It rejects missing, duplicate or unknown IDs, incompatible storage and cycles. This pure helper leaves the built-in registry unchanged. Use `moduleStores` for an installation's selected screens.

## Dashboard integration

Keep the existing configureAdmin API for built-in policies. To opt into the full dashboard, implement DashboardHost with a services object keyed by module. Provide a service object or function for overview and every enabled module, even when a service only supplies display data. The host defines their domain methods. See the [typed consumer](../../tests/fixtures/dashboard-contract.mts).

Call `configureDashboard(config, routes, services)` at installation startup. It throws on invalid configuration. Supply at least one allowed role, one overview link, one destination per enabled feature and optional costing, production and catalog extensions. Destinations must match routes.href(module). Use unique absolute internal paths composed of letters, digits, underscores, tildes and hyphens in slash-separated segments. Root is allowed. Supply resource IDs separately. The startup result contains unfiltered server configuration. Never use it as authorized navigation.

Call `withDashboard(host, request, module, operation, work)` on each server read and write. Bind module and operation in server code. It resolves a fresh principal, validates the installation and checks role, feature and operation before invoking work. GitHub subjects must match the local actor ID even on reads. Every write requires both read and write access for a GitHub owner. Extension operations also require an explicit true decision from authorizeExtension. The guard reuses one active membership and its filtered links for the duration of this call. Denial returns null. Lookup, configuration and handler failures propagate to the host. Use a non-null success result to distinguish it from denial.

Pass only brand, theme, active and filtered links from the callback to the shell. Keep principal and service on the server. Check each separate resource or metric independently. The host still enforces installation isolation, service contracts, resource permissions, post-commit invalidation and safe error handling.

The withDashboard callback also receives githubActor and canWrite(). The actor is null unless the verified GitHub subject matches the resolved actor ID. Use canWrite() to decide which controls to display. A subsequent submission must independently call the write guard with its current request.

### Optional presentation preferences

The additive `DashboardConfig.presentation` contract contains only safe display
preferences; use `configurePresentation` to validate and fill defaults. Supported
fields are same-origin static logo path, Intl-supported locale, named time zone,
metric or us-customary unit preset, and 3x5 or 4x6 recipe print card size. The scoped
read guard returns the normalized preferences with its authorized brand/theme/link
frame. None grants access to an installation, role or module. Existing hosts may omit
presentation entirely. The private dashboard's declarative configuration helper
generates this contract; see [business settings](../dashboard/README.md#declarative-setup).
