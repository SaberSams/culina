# Business configuration

Configuration is supplied by the integrating application. Keep trusted configuration on the server and pass only presentation settings and authorized data to client components.

| Concern | Contract |
| --- | --- |
| Identity | Verified provider and subject; database-scoped lookup |
| Admin UI | Name, hex accent/sidebar colors, roles, features and internal navigation |
| Stock | Dedicated database; lowercase primary location slug |
| Count strategy | `shift` (default, full coverage) or `physical` (selected items) |
| Recipe categories | Nonempty labels with distinct initial letters; stable lock key |
| Public catalog | Approved product/variant data and current evidence; public asset paths |
| Costing | USD quotes and explicit compatible units; Pacific calendar date for estimates |

Use `configureAdmin` for feature enforcement and `createKitchen` for stock and recipe settings. See the [admin](../packages/admin/README.md) and [kitchen](../packages/kitchen/README.md) package references. Do not substitute client-supplied settings for trusted authorization or connection selection.

## Shared dashboard configuration

The private dashboard server entry adds [declarative business settings](../packages/dashboard/README.md#declarative-setup)
using `configureBusinessDashboard`. It generates the existing policy and route
contracts from validated name, enabled modules, roles, base path, labels, theme,
local logo, locale, time zone, unit preset and recipe card size. The host must bind
that config, route namespace, scoped services and account lookup to the same
trusted installation. Do not expose the server config as a client-side settings blob.
Only allowlisted presentation values and authorized view data enter client props.
A browser-supplied tenant ID or feature flag is never trusted proof of membership.

Locale formats numeric overview metrics; the current domain calculators and forms
remain English/USD. The time zone selects the initial costing date and should also
be supplied to catalog storefront projection. Existing price-book validation and frozen
production costing use the Pacific domain calendar; this preference does not change
those business rules. Unit presets affect new ingredient
form choices only, not saved canonical quantities or recipe yields. Both recipe
print sizes are supported without schema changes. Invalid startup settings fail closed.

## Server startup

Build each installation from trusted settings before accepting traffic. Supply the same location and categories to createKitchen and the dashboard adapters. Validate the complete configuration with configureModules from the UI modules entry. Pass its returned keys to checkInstallation from the database installation entry. Use the full deployment configuration even when the first user has limited access. Keep the operator process separate.

```js
import { configureModules } from "@sabersams/culina-ui/modules";
import { checkInstallation } from "@sabersams/culina-db/installation";

export async function verifyStartup(session, settings, config, routes, services) {
  const modules = configureModules(config, routes, services);
  await checkInstallation(session, { ...settings, modules });
}
```

Here settings contains locationId and the optional schema. The startup checks validate registered destinations, required service methods, recipe category initials, stock labels, package sizes and public ID prefixes. Use the same pack sizes for the catalog and production adapters. Host adapters still own authorization, connection selection and the correctness of returned data.

## Driver contracts

| Boundary | Required behavior |
| --- | --- |
| Startup | A parameterized query(text, values) returning an object with rows. Support PostgreSQL text arrays, integer versions and JSONB objects. |
| Operator | One exclusive PostgreSQL connection per transaction with parameterized query and trusted multi-statement exec. Keep advisory locks, savepoints and rollback on that connection. |
| Kitchen reads | A SQL template tag with query returning row arrays and transaction returning ordered batched results. Keep numeric quantities as decimal strings. |
| Kitchen writes | A fresh pool factory with connect, a leased client with query returning rows and rowCount, release(discard) and pool end. Preserve transaction affinity. |
| Listing, price and production stores | A parameterized run(text, values) returning the rows array. Use the installation database and a trusted search path resolving core tables in public. |

For PostgreSQL or Neon, use a session-capable driver for interactive transactions. Never substitute a series of independent HTTP requests for a leased session. See [database deployment](database.md#managed-module-deployment).
