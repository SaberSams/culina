# @sabersams/culina-dashboard

**Private development package, not a published release.** This workspace provides a shared
administration shell, overview, and authorized host-page composition boundary. It composes the existing operational screens without replacing domain or permission APIs. It does not yet
provide a deployable Next.js application, authentication provider or database. The server-only
App Router binding is documented in the [Next.js host adapter guide](../../docs/next-host.md). See the
[architecture decision](../../docs/decisions/004-dashboard-package.md) for planned work.

## Entry points

| Import                                  | Responsibility                                                                                                                                                                                                                      |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@sabersams/culina-dashboard`           | Existing AdminTheme, Dashboard, DashboardState, Metrics; DashboardShell, DashboardPanel, DashboardOverview, DashboardPageState and associated presentation types; type-only module/action contracts                                 |
| `@sabersams/culina-dashboard/server`    | Existing configureModules, renderModule, submitModule, recipePhoto and host types; configureBusinessDashboard, createNextDashboardHost, renderDashboardModule, renderDashboardOverview and renderDashboardPage for the shared shell |
| `@sabersams/culina-dashboard/shell.css` | Optional scoped shell styling, layered after the UI dashboard stylesheet                                                                                                                                                            |

The facade delegates to the public admin and UI module APIs. No authorization or domain logic is
duplicated. The server export has no browser resolution; the host must also keep it out of
client components and browser dependency graphs. Type-only imports do not execute code.

The application owns stylesheet placement. Load the base UI styles first, then the shell layer:

```ts
import "@sabersams/culina-ui/dashboard.css";
import "@sabersams/culina-dashboard/shell.css";
```

Load `@sabersams/culina-ui/recipes.css` and `@sabersams/culina-ui/reader.css` for recipe
workflows as needed. The shell reuses the UI sidebar, skip link, focus indicators, theme contrast
and responsive navigation without duplicating those primitives.
Use the framework's supported server-action transport, and validate inputs and authorization
on every request.

## Host integration contract

### Declarative setup

The server-only `configureBusinessDashboard(settings, services, invalidate)` validates
a deployment's settings and generates the existing `DashboardConfig`, canonical
`DashboardRoutes` and registered module list. It invokes `configureModules` for adapter
validation, not migrations or domain operations. It copies and freezes settings; it
does not retain arbitrary objects or accept credentials, IDs, connection strings,
request data or authorization callbacks in the declarative settings.

```ts
import {
  configureBusinessDashboard,
  type BusinessDashboardSettings,
  type ModuleServices,
  type DashboardRoutes,
} from "@sabersams/culina-dashboard/server";

const settings = {
  name: "Example Kitchen",
  enabledModules: ["overview", "inventory", "recipes"],
  basePath: "/manage",
  logo: "/assets/kitchen.svg",
  theme: { accent: "#146452", sidebar: "#173730" },
  roles: ["owner", "employee"],
  locale: "en-US",
  timeZone: "America/Denver",
  preferredUnits: "metric",
  print: { cardSize: "3x5" },
  labels: { recipes: "Recipe book" },
} as const satisfies BusinessDashboardSettings;

export function configure(
  scopedServices: ModuleServices,
  invalidate: DashboardRoutes["invalidate"],
) {
  return configureBusinessDashboard(settings, scopedServices, invalidate);
}
```

| Field          | Required / default                         | Behavior                                                                                                                                          |
| -------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| name           | Required, nonblank, at most 100 characters | Displayed beside an optional logo                                                                                                                 |
| enabledModules | Required, unique keys including overview   | Registered module flags; missing adapters fail startup                                                                                            |
| logo           | Optional                                   | Same-origin static PNG, JPG, JPEG, WebP or SVG path without query, fragments or traversal; the host serves the asset                              |
| theme          | accent #146452, sidebar #173730            | Six-digit hex colors with existing contrast-aware foregrounds                                                                                     |
| basePath       | /admin                                     | Canonical internal root or segment path, no trailing slash except /; e.g. /manage/recipes                                                         |
| roles          | owner                                      | Recognized roles owner, manager, employee; restricts existing permission policy                                                                   |
| labels         | Built-in English labels                    | Optional nonblank labels for enabled modules only                                                                                                 |
| locale         | en-US                                      | Supported BCP 47 locale for numeric overview metrics; display only, not full UI translation                                                       |
| timeZone       | America/Los_Angeles                        | Recognized named IANA zone/UTC for initial costing price date; pass the same zone to host storefront projection                                   |
| preferredUnits | metric                                     | metric or us-customary: preferred choices in ingredient forms, default mass g or lb; stored ingredient units and canonical g/L/each are unchanged |
| print.cardSize | 3x5                                        | 3x5 or 4x6 landscape inch recipe card; existing overflow handling retained                                                                        |

The new time-zone preference does not change existing price-book validation or frozen production costing dates (both still use the Pacific domain calendar). Changing those business rules requires a separate reviewed domain change.

No module is granted to an actor by settings alone. Reject invalid names, unsafe paths,
unknown fields, duplicate or unknown flags/roles, disabled labels and enabled modules
with no eligible configured role. Extensions require an eligible owner and explicit
host extension authorization. Storage dependencies remain independent of screen visibility;
use the returned modules with the database installation check. For invalid settings,
log only the field-level validation message in trusted operator tooling and fail startup;
show a generic unavailable response to visitors, never raw settings or credentials.

`routes.href(module)` builds the canonical module path; the host mounts its authorized
page there and the private recipe photo endpoint at the recipes path plus /photo.
`routes.invalidate` filters affected modules to enabled destinations and preserves the
public-change flag. The host owns actual revalidation, including public paths. No new
tenant router, membership system or session implementation is introduced. Select the
installation using trusted deployment context or verified membership before choosing
its configured host; bind its lookup and services to that same installation. A base
path, browser flag, logo, location slug or request-provided business ID proves no access.

Use `ModuleHost<RequestContext>` from the server entry: the request context is created by the
host on the server, never accepted from a browser command. `verifiedIdentity` verifies the
session and returns a recognized provider/subject (or null). `withInstallation` binds the
trusted installation's configuration, active account lookup, extension authorization and
`ModuleServices` to the same database. The existing admin guard resolves the actor using that
lookup. Do not supply an actor or role from a form or treat the visible navigation as authority.

Supply canonical internal routes and post-commit invalidation through `DashboardRoutes`.
Validate configuration and module adapter methods with `configureModules` before accepting
requests; verify the selected installation's storage using the db installation entry. For
operational screens in the shared shell, call `renderDashboardModule`; legacy hosts can still use `renderModule`. For mutations, bind a server action that reconstructs
the current request and invokes `submitModule(host, request, command, input)`. Use
`recipePhoto` for the authorized private photo route. Never expose host services or raw
credentials in props. Existing kitchen and module commands require an active GitHub owner
whose actor ID matches the verified provider subject; this scaffold does not expand those
permissions or establish new authentication methods.

## Shared shell and overview

The desktop sidebar becomes wrapped top navigation at 960 CSS pixels and a two-column
link layout on phones up to 540 pixels. Navigation is native links, with no required
client script for switching layouts. The UI primitive remains responsible for the skip
target, one main landmark, page heading and theme contrast. The shell adds grouped
overview metrics, named panels, a header action slot and a content slot.

Use the server helpers for a registered route, rather than deciding permissions from
the location or visible links. For example, this host function accepts a trusted,
server-created request:

```ts
import { renderDashboardOverview, type ModuleHost } from "@sabersams/culina-dashboard/server";

export function overview<R>(host: ModuleHost<R>, request: R) {
  return renderDashboardOverview(host, request);
}
```

The overview requests summary metrics and one group per authorized module, never
metrics from a disabled or denied module. An authorized module with no metrics
displays an empty state. No data is persisted by the shell.

A host may compose a custom read-only page within an already registered module:

```ts
import { createElement as h } from "react";
import { DashboardPanel, Metrics } from "@sabersams/culina-dashboard";
import { renderDashboardPage, type ModuleHost } from "@sabersams/culina-dashboard/server";

export function summary<R>(host: ModuleHost<R>, request: R) {
  return renderDashboardPage(host, request, "overview", async ({ service }) => ({
    content: h(DashboardPanel, {
      title: "Locations",
      children: h(Metrics, { items: await service.metrics("overview") }),
    }),
  }));
}
```

The callback is invoked after the existing admin read guard resolves the installation,
principal, registered route and module policy. It receives a typed scoped service,
authorized links and a write-control hint. It must only perform authorized reads;
`canWrite` is not an authorization token. Use `submitModule` (or a separately guarded
host mutation) for every write. Keep services, identity, connection details and raw records
on the server. Do not place them in any client props.

The page title, brand, active navigation and theme are supplied by the authorized
configuration, not request input. Optional safe subtitle/actions and content let the host
extend the presentation. Return null **from the callback** for an authorized missing
record; the shell shows its not-found state. If that read throws, the shell displays a
generic error without raw error details. If the outer server helper returns null, the
request was denied or unregistered; the host must respond with an appropriate generic
access or not-found response, without private content. Session, lookup and configuration
errors before authorization propagate: the host must fail closed and map them to a safe
unavailable response. Do not render private shells from those errors.

For presentational-only composition, use `DashboardShell` with already-authorized links
and selected view data, and `DashboardPanel` with a section heading. Use
`DashboardPageState` for loading, empty, error or not-found feedback; optional recovery
actions must be real links/buttons supplied by the host. The component has no permission
enforcement, and arbitrary host content must follow accessibility and privacy requirements.

The typed synthetic consumer in `tests/fixtures/dashboard-package-contract.mts` is
compiled against packed artifacts. The read-only shell HTTP fixture in
`tests/fixtures/dashboard-shell.mjs` uses two fictional profiles, light/dark brand
surfaces and an employee role. These fixtures are not production auth or DB adapters.
Set `CULINA_CHROME` to a working Chromium executable when running `npm run test:package`
to additionally exercise keyboard navigation, focus, active routes, contrast, controls and
overflow at 390, 820 and 1280 CSS pixels. Full host security and deployment verification remain later milestones.

## Operational modules

Use `renderDashboardModule` for all registered screens, including overview. The server
entry delegates to the existing authorized UI module renderer with a presentation frame;
read authorization, query parsing, writes, domain validation and persistence remain with
the underlying packages. No new module or command is registered. Denied screens receive
null; authorized read errors display generic feedback; pre-authorization failures propagate
to the host's fail-closed boundary.

```ts
import {
  renderDashboardModule,
  type Dispatch,
  type ModuleHost,
  type ModuleQuery,
} from "@sabersams/culina-dashboard/server";
import type { DashboardModule } from "@sabersams/culina-dashboard";

export function screen<R>(
  host: ModuleHost<R>,
  request: R,
  module: DashboardModule,
  dispatch: Dispatch,
  query: ModuleQuery = {},
) {
  return renderDashboardModule(host, request, module, dispatch, query);
}
```

The host must validate/normalize the scalar route and query values, bind a stable server
action that rebuilds the trusted request for each `submitModule` call, and invalidate affected
registered views after commit, including public projections when requested. A committed write
with an invalidation warning is not permission to replay it; refresh and check persisted state.
Preserve operation/receipt/scan IDs for exact retries; use current revisions for edits.
See [UI module contracts](../ui/README.md#dashboard-modules) for service and route details.

| Module     | Available workflow                                                                                                                                                     |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview   | Authorized metrics and module links                                                                                                                                    |
| Inventory  | Ingredients, on-hand stock, movements, barcodes, physical counts                                                                                                       |
| Purchasing | Suppliers, purchase orders, delivery receipts                                                                                                                          |
| Recipes    | Owner card reader/editor, package-weight or batch-size preview, original directions and 3 × 5 or 4 × 6 print; existing employees receive active read-only card details |
| Costing    | Dated ingredient estimates, batch count, manual price scenarios and confirmed yield; incomplete costs suppress totals and margins                                      |
| Production | Plan batches against market/product/card revisions, pack and close with frozen costing and confirmed quantities                                                        |
| Catalog    | Product/menu variants with manual prices and explicit approval; market/event dates and opening hours; edits revoke publication                                         |

The cost scenario is an estimate, not an automatic selling-price recommendation; published
prices come only from reviewed listing revisions. Public consumers must use the catalog
`storefront` projection, not admin drafts or the raw service response. Employee shifts,
availability, rosters, payroll and time tracking are not implemented; see [workforce scheduling scope review #58](https://github.com/SaberSams/culina/issues/58).
Read-only recipe detail retains its prior behavior (no editor, temporary scaling or print control).
No new permissions or inferred yields/prices are introduced.

Run the [disposable reference](../../reference/README.md) with the new shell:

```sh
npm run reference -- --dashboard truck
npm run reference -- --dashboard bakery
npm run test:reference -- --dashboard
```

The nine-archive package check also executes both operational profiles, including route/command
denial, persisted refresh, exact movement/scan/receipt retries, invalid/stale inputs, incomplete
costs and explicit public price/market approval. With Chromium it checks the mounted recipe
scale preview, print media styles and a one-page 5 × 3 or 4 × 6 inch PDF for each short seeded card alongside responsive screen layout. The reference host
is synthetic loopback-only. The separate Next.js fixture verifies production builds and
actual Server Actions against disposable services; it is not a production application.

## Installation and compatibility

From the Culina repository root, use the supported Node version and run:

```sh
npm ci --ignore-scripts
npm run build
npm run test:package
```

The package is private in the workspace; the version `0.1.0-rc.1` is a build-time placeholder,
not proof of availability in GitHub Packages. The package verification installs all nine local
archives in a disposable consumer, including the eight existing packages. No registry token or
live database is required. Do not add this unpublished package to a production app.

When a later coordinated release is approved, install matching exact versions of the dashboard
and all required Culina peers (including the host's db adapter), React/React DOM 19, and commit
the lockfile. Follow the main repository release guide for restricted registry access.
Existing eight-package consumers and the default development-only reference retain their entry
points and release set. The new configuration and UI composition adapters change the local admin/UI artifacts; coordinate
a new release version at #51, never overwrite an existing published archive. The shell requires no migration.
