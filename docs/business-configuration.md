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

## Guided setup

On the persistent platform, open **Business settings → Guided setup** at `/admin/setup`. See the [owner walkthrough](../starter/README.md#guided-setup-for-owners) and [configuration upgrade](database.md#guided-setup-progress). The setup page reads the saved profile, requires an active owner for every change and resumes across sessions. A visitor sees only the operator handoff. The sandbox has no setup route.

## Portable installation settings

The platform keeps [business settings](../starter/lib/business-settings.ts) separate from [deployment configuration](../starter/lib/environment.ts). The persistent application reads the current revision from its own PostgreSQL database. A trusted operator imports the installation's non-secret legacy preferences once. The [operator guide](platform.md#update-and-recovery) covers the transition. Use the [owner controls](#owner-workflow) for subsequent edits.

### Example profile

This fictional profile contains the required version 1 fields and a few optional preferences. It is a validation example. The current host does not read a JSON file.

```json
{
  "schemaVersion": 1,
  "name": "Example Kitchen",
  "businessType": "food-truck",
  "currency": "USD",
  "timeZone": "America/Los_Angeles",
  "category": "Meals",
  "primaryLocationId": "prep",
  "locations": [{ "id": "prep", "name": "Prep room" }],
  "website": { "description": "Seasonal meals at the market." },
  "hours": [{ "day": 6, "opens": "09:00", "closes": "14:00" }],
  "contact": { "email": "hello@example.test" },
  "enabledModules": ["overview", "inventory", "recipes"]
}
```

### Resolution and compatibility

1. Fresh setup validates `upgradeBusinessSettings(legacyPreferences())` before writing the core checkpoint and checks the same input on resume. The operator imports these settings only while applying configuration migration 001. The import recognizes `BUSINESS_NAME`, `BUSINESS_DESCRIPTION`, `BUSINESS_ACCENT`, `BUSINESS_TIME_ZONE`, `BUSINESS_CURRENCY`, `RECIPE_CATEGORY`, `STOCK_LOCATION` and `STOCK_NAME`. Version 0 represents that input shape only. An empty environment yields Food business, Meals, Prep room (`prep`), America/Los_Angeles, the description “Menu and upcoming events.” and all seven existing modules. Review each value before import. The primary ID must match the installed stock location.
2. For an existing installation, `readConfiguration` validates the ledger, current revision, profile, selected location and activation records together. Saved settings take precedence over every legacy preference. Only absent optional fields receive framework defaults. A missing, incomplete, older or future record fails validation. Never fall back to bootstrap after a failed read.
3. During local development, `CULINA_DEV_ACCENT="#226644"` previews one color after validation. It requires `NODE_ENV=development`, a loopback application origin and no Vercel metadata. The resolver revalidates a fresh copy. Exclude this variable from builds, operator commands and persisted values.
4. Use `upgradeBusinessSettings` for explicit imports and operator conversions. Each step advances one schema version and the result must satisfy the current parser. Running it again on a current record preserves its values. Schema versions are independent of deployment versions and edit revisions.

### Field rules

| Scope | Rules and defaults |
| --- | --- |
| Identity and website | Require a nonblank name up to 100 characters, an alphabetic recipe category up to 60 characters with spaces or hyphens, and a website description up to 300 characters. Business type defaults to `other`. Additional choices are `bakery`, `cafe`, `food-truck`, `market-vendor` and `restaurant`. |
| Financial and regional settings | Require `USD` and a supported IANA time zone or `UTC`. An explicit bootstrap `BUSINESS_CURRENCY` must also be `USD`. Locale defaults to `en-US`, preferred units to `metric` and print card size to `3x5`. The dashboard also supports `us-customary` and `4x6`. No stored units, prices or costing dates change. |
| Locations | Provide 1–100 unique lowercase stock slugs and names. The primary ID must match a listed location and the existing installation. Extra locations describe the profile only. Stock operations still use one verified primary location. |
| Hours and contact | Default to no published hours or contact details. Use up to 84 nonoverlapping local intervals with ISO weekdays (Monday 1 through Sunday 7) and 24-hour `HH:mm` times. Split overnight intervals at midnight using `24:00` for the closing time. Optional email, phone and address are plain text. |
| Theme and pages | Accent and sidebar default to `#146452` and `#173730`. Use six-digit hex colors and an optional local static logo path. Navigation defaults to `home`, `menu`, `schedule` in that order. Require home and unique built-in page IDs. No arbitrary URLs, markup fields or scripts. |
| Modules | Require unique module IDs including `overview`. Supported options are `inventory`, `purchasing`, `recipes`, `costing`, `production` and `catalog`. The list alone grants no access. Membership, role checks and storage planning remain server responsibilities. |

The parser rejects unknown keys at every level. Keep the database URL, schema, canonical origin, OAuth and session secrets, owner IDs, roles and route configuration outside the profile. The host projects explicit fields into the dashboard and installation plan. Hours and contact remain private. The storefront keeps home and uses the saved order for optional menu and schedule links. A menu or schedule URL requires both the corresponding navigation entry and an enabled catalog. An unavailable page returns 404 before listing reads. Hiding a page leaves its saved approvals intact. Do not serialize the full record into browser props or log rejected values.

### Editing and consistency

The [server adapter](../starter/lib/host.ts) binds `saveBusinessSettings(expectedRevision, input)` to the current origin, session and database. This complete-profile helper stays server-only. Pass a complete portable profile and its positive integer edit revision. Use the original stored values for editing so local previews stay out of the saved data. Never take a database, actor, role or deployment option from form fields.

The [configuration service](../starter/lib/configuration.ts) locks the verified GitHub owner's active account, validates the profile and installed storage, and advances the current revision only if it still matches. A primary stock location change requires a separate data migration. Each successful edit updates activation records and appends one audit snapshot in the same transaction. A stale edit raises `ConfigurationConflict`. Reload, compare and reapply the intended change. Never replay an uncertain commit without reading the current revision first.

For general settings edits, after commit the host clears its local installation cache and revalidates the admin layout, home, menu and schedule. `{ revision, refreshed: false }` means the edit committed but refresh failed. Refresh the affected paths separately. Workers retain their own connection pool, read the current snapshot on every access and reuse services only for matching revisions and effective settings. Restart the host to change its database. Already running requests may finish on their original revision. The storefront uses the saved branding, description and time zone. Disabling catalog suppresses its public projection. The dashboard uses the saved module list with its existing role policy.

The [module registry](module-registry.md#screens-and-backing-stores) maps each ID to its route, service, commands and required storage. To change visibility, start from the complete saved profile and replace only `enabledModules`. For example, `["overview", "production"]` keeps costing and catalog out of navigation while retaining both stores. Never copy a storage plan into the screen list.

The server validates both the saved and proposed plans. It checks the combined storage requirements on the same database connection before advancing the revision. An edit cannot hide damaged storage by removing the last screen that needs it. The server writes only the requested flags, then checks the new snapshot and activation rows before commit. If a check fails, leave the previous revision in place and investigate the installation. Never repeat the preferences import to repair a failed read.

After building the workspaces, run `node --test tests/business-settings.test.mjs tests/configuration.test.mjs tests/module-registry.test.mjs tests/starter-deployment.test.mjs` from the repository root. See [database history](database.md#platform-configuration) and [verification](verification.md#persistent-application-checks).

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

## Owner workflow

After the [access upgrade](database.md#owner-access-upgrade), open **Overview → Business settings** at `/admin/settings`. The starter opts into the shared host's `ownerSettings` link. Each request verifies the GitHub session and active local owner. The page shows the framework version and a read-only check of required storage. Failure to open the dashboard requires operator help.

- Edit the profile, contact information, colors or regional preferences. Check public changes on the home page. Other version 1 fields, including hours, navigation, print preferences and stock references, stay unchanged.
- Confirm module changes separately. Overview stays enabled. Production retains batch planning even with catalog and costing hidden. Hiding catalog removes public listings without withdrawing approvals.
- Verify the numeric GitHub ID independently before granting access. Choose the target role and confirm. Promote another active owner before reducing your own access. Sessions use current membership on their next request.
- Reload and compare after a conflict. The settings revision covers profile, branding, modules and website edits together. The roster has its own revision. If refresh fails, verify the committed values before making another change.

### Storefront themes

In **Business settings → Storefront themes**, an active owner can [preview and apply a preset](public-themes.md#preview-and-switch). The preview uses the live homepage, enabled pages and approved listings, including the current order and market date filter. With Catalog disabled only the homepage is available. Public URLs cannot select a theme or access a private preview.

Version 1 accepts an optional `website.preset`. Missing means Classic, regardless of business type. The signed confirmation binds the preset ID, owner, origin and settings revision. Saving changes only this selection and appends an audit revision. The host refreshes the dashboard and all public pages after commit. Branding, business type, drafts, publication status, approvals and operational data stay intact.

Upgrade every reader before the first theme change. No SQL or settings import is needed. Earlier readers reject the extra field. To return to the original layout, apply Classic on the updated host. This removes `website.preset` from the current snapshot and preserves audit history. Before a code rollback, pause edits and verify the intended reader against a disposable copy, including other optional fields. If incompatible, keep a compatible build and repair forward.

### Homepage publication

Open **Business settings → Website content**. Enter only customer-facing information. Stock locations, employee contacts and market records are independent. The editor leaves optional fields empty until explicitly supplied. Use up to 12 distinct locations and direct HTTPS Instagram or Facebook profile links. Omit tracking queries, credentials, fragments and redirect links.

Enter weekly hours in the local time zone, for example `America/Los_Angeles`. Sunday `22:00-02:00` becomes Sunday `22:00-24:00` and Monday `00:00-02:00`. Edit both pieces after saving. Overlapping hours are rejected. Weekly times stay fixed on the local clock through daylight saving changes. Changing the displayed zone keeps the same clock times and leaves event times alone.

1. **Save draft and preview** writes the private draft. Only active owners can view the preview. Check every link and address before confirming publication.
2. **Publish homepage content** copies the reviewed revision to the public homepage. Later drafts leave that copy unchanged. On conflict, reload the latest draft and review again.
3. **Withdraw homepage content** hides the published fields and keeps the saved draft. It leaves branding, menus and events alone. Previously downloaded copies may remain.

Version 1 retains the original public `website.description`. Optional `website.draft` is private. Missing `website.published` keeps the original description live, a snapshot replaces it, and explicit `null` hides both. Each write uses the existing revision and audit transaction. For homepage edits, only publication and withdrawal revalidate the public homepage after commit. Drafts refresh the owner views only.

No migration is needed. Upgrade all readers before editing. Older validators reject the new keys. Prefer rolling forward with a compatible reader. For a downgrade after edits, pause writes and verify a matching application and database backup in isolation. Reconcile later changes and withdrawals before restoring traffic. Never reset settings or repeat import.

### Menu, schedule and navigation

With **Catalog** enabled, open **Business settings → Menu and schedule**. Use **Review listings in Catalog** to approve or withdraw individual products and events. A page draft stores display choices only. Each preview and public request reads current listings, so a withdrawn stop or an outdated ingredient statement cannot be restored by publishing an old layout.

1. Choose which pages appear and which link comes first. Home remains available through the business name. The header and homepage use the same order. The first destination gets the prominent button.
2. Order products by most recent publication, product name or category and product name. Show all remaining market dates or just the earliest date with eligible stops. That date can include multiple stops in start-time order.
3. Select **Save page draft and preview**. Follow the links to inspect the draft on each enabled page. Preview uses the live homepage content and current approved listings. Changes to homepage copy have a separate draft.
4. Confirm **Publish page settings** and open the site signed out. A hidden destination has no link and returns 404 even with a preview query. An enabled page with no eligible listings shows an empty message.
5. **Withdraw public pages** hides both pages and retains the draft. If there was no draft, the previous choices become the draft. To restore the pages, preview and publish again. To keep a product or event off the site when a page returns, withdraw that listing in Catalog.

Events use the business profile time zone independently of homepage hours. Future events appear before opening and stay visible until the local closing minute. A closing time skipped by a clock change expires when the clock jumps past it. A repeated closing time expires on its first occurrence. The next eligible date appears on the next request without an owner edit.

The [page settings adapter](../starter/lib/public-pages.ts) preserves version 1 `navigation` as the live page list. Optional `website.listings` contains `menuOrder` (`recent`, `name`, `category`) and `marketDates` (`all`, `next`). Missing options preserve the existing publication order and all eligible dates. Private `website.pagesDraft` contains both options and its own navigation. There are no listing copies, custom URLs or new tables.

Only active owners with Catalog enabled can use the editor and preview. A signed action must match the installation, owner and current settings revision. Concurrent edits require another review. Drafts refresh owner views only. Publication and withdrawal also refresh home, menu and schedule after commit. Disabling Catalog hides the editor and both pages while preserving settings and approvals. Re-enabling it restores the saved visibility rules.

Upgrade all readers before saving a draft. No SQL migration is required. To undo a presentation change, republish the previous choices or withdraw both pages. Older validators reject the optional keys once written. For a code rollback prefer a compatible reader or pause writes, verify a matching backup in isolation and reconcile subsequent edits and withdrawals before resuming service. Never repeat the settings import.
