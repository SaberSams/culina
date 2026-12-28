# Culina UI

React 19 is supplied by the host. Import `@sabersams/culina-ui/dashboard.css` once in the layout. AdminTheme provides accent and sidebar colors. Dashboard renders brand, title, subtitle, actions, links, active path and children. Metrics accepts an items array of label/value pairs. Choose accessible contrast and meaningful unique labels.

The host owns authentication, authorization, routing, data fetching and server action implementations. Bound components receive authorized display data and callbacks; they do not provide a database connection or security boundary.

Use one Dashboard per page within AdminTheme. Supply links and active from the authorized admin callback. The sidebar switches to wrapping navigation at 960 CSS pixels. Tab to the skip link and press Enter to focus the content. The theme selects black or white text for each brand color.

Use DashboardState with kind loading, error or empty and a safe message as children. Supply an optional recovery action for empty or error states. In the controls entry, FormSection wraps labeled fields with a legend inside the host form. TableRegion requires a caption and accepts table children such as thead and tbody. Tab to its named scroll region and use arrow keys for wide tables.

## Public entry points

All subpaths below use the `@sabersams/culina-ui` prefix.

| Entry                                     | Purpose                                                                     |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| root                                      | AdminTheme, Dashboard, Metrics, DashboardState                              |
| /workflows                                | Workflow and Submit client components for reference hosts                   |
| /modules                                  | Server-side screen rendering, private photos and command dispatch           |
| /controls                                 | Dialog, Field, Notice, DataTable, FormSection, TableRegion and action types |
| /inventory-client                         | bindInventoryClient                                                         |
| /barcode-catalog                          | bindBarcodeCatalog                                                          |
| /start-client                             | bindStartClient                                                             |
| /count-client                             | bindCountClient                                                             |
| /supplier-client                          | bindSupplierClient                                                          |
| /adjustment-form                          | bindAdjustmentForm                                                          |
| /receive-form                             | bindReceiveForm                                                             |
| /order-form                               | bindOrderForm                                                               |
| /order-transitions                        | bindOrderTransitions                                                        |
| /catalog                                  | bindCatalog                                                                 |
| /editor                                   | bindEditor                                                                  |
| /lines                                    | bindLines                                                                   |
| /forms                                    | bindForms                                                                   |
| /dashboard.css, /reader.css, /recipes.css | Styles                                                                      |

Use the exported declarations to supply binder props and callbacks. Do not deep-import internal reader, picker or production types; use public binders.

## Dashboard modules

Import `@sabersams/culina-ui/modules` on the Node server only. This entry composes the dashboard and domain packages. Install matching releases of admin, auth, costing, catalog, kitchen and core, plus React and React DOM 19. The extra peers are optional for consumers using only the existing UI entries. Load dashboard.css, recipes.css and reader.css in the host layout.

Call `configureModules(config, routes, services)` on the server before accepting requests. It validates dashboard registration, enabled service methods and module settings and returns the enabled keys for [database startup checks](../../docs/business-configuration.md#server-startup). It does not call domain methods or migrate a database.

Implement ModuleHost with trusted request and installation adapters. Configure the module destinations and only supply services for enabled modules. Each installation owns its connections, account lookup, routes and post-commit refresh. The service keys match DashboardModule.

| Module     | Service inputs and behavior                                                                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| overview   | Supply metrics(module) returning a promise of label/value pairs for the signed-in user. It runs only for authorized links, including overview. Use unique labels and return an empty array when a metric is unavailable. |
| inventory  | Provide kitchen from createKitchen and stockName. Use view values stock, ingredients, barcodes and counts. Supply id with counts to resume or inspect a session.                                                         |
| purchasing | Provide kitchen and stockName. Use view orders or suppliers. Supply the order id for editing, submission, cancellation or receiving.                                                                                     |
| recipes    | Provide kitchen and the same categories used to create it. Mount recipePhoto at the recipes path plus /photo with the id query parameter. Serve authorized bytes privately with caching disabled.                        |
| costing    | Provide kitchen and quotes() returning dated USD quotes with current archive flags. Optional query fields id, day and runs select a card, price date and batch count. Missing prices suppress margins.                   |
| production | Supply the production store and options() returning markets and choices with current revisions and pack sizes. Keep projected data limited to what production users may see.                                             |
| catalog    | Provide the listingStore instance, kitchen, a map of piece counts to labels in sizes, and a product ID prefix. Draft edits reset approval. An owner must review again before publication.                                |

For owner price entry, bind `costing.quotes` to `prices.history` and the optional
`costing.recordPrice` to `prices.record` from the same `priceBook(run, schema)`. The
`price` command requires both read and write authorization for costing. Its form carries
a UUID for retries, an active ingredient, a Pacific purchase date through today, a positive
quantity, a compatible unit, the nonnegative USD total and a source. The host supplies the
verified actor separately. Omit `recordPrice` to retain a read-only estimator.

### Request handling

Call `renderModule(host, request, module, dispatch, query)` for a registered screen. Pass scalar query values. Denied or disabled routes return null. Map this to a denied or missing response. Data loading failures return an error state. Provide the host framework's pending UI and error boundary for rendering and transport failures.

An optional sixth argument, a `ModuleFrameRenderer`, receives only the resolved presentation frame (brand, theme, title, subtitle, active route, authorized links and rendered content). It runs inside the read guard, with no scoped service or actor argument. Authorized data-loading failures become generic content; pre-authorization errors propagate when a custom frame is supplied. The default five-argument behavior is unchanged. The private dashboard uses this hook to wrap the existing operational views in its shared shell.

Each command accepts only its [documented form or recipe fields](src/module-input.ts). Remove client-supplied identity, approval, location, installation and feature metadata. Extra fields now fail the submission. Only aligned order and receipt columns can repeat. [Server projections](src/module-views.ts) keep actor IDs, unknown adapter fields and hidden inventory balances out of workflow props and saved card responses. Stock history still records the actor in the database.

Pass a stable server action as dispatch. It receives only command and input. On every submission resolve the current request again and call `submitModule(host, request, command, input)`. Never reuse a render-time principal. The command determines which module needs write permission, including ingredient creation from the recipe editor. All persisted changes require a verified GitHub actor matching the active owner. Keep application-specific resource checks, origin checks, anti-forgery protection, user-facing error boundaries and request size limits in the host.

The result includes ok and message, and may include an ID or saved card. Refresh the affected routes after commit, ignoring unregistered destinations. A refresh failure returns a successful save with a warning. On uncertain outcomes, check stored state before retrying. Preserve operation, receipt, batch and scan IDs for retries. Use current revision values when editing.

The [integration tests](../../tests/modules.test.mjs) show synthetic hosts, screen queries and command payloads. These screens do not install schemas, provision users or expose a public storefront.

## Example

Server-render a metrics component using React 19 in a disposable script. In a browser application, also import the dashboard stylesheet in the host layout.

```js
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Metrics } from "@sabersams/culina-ui";

console.log(
  renderToStaticMarkup(createElement(Metrics, { items: [{ label: "Recipes", value: 3 }] })),
);
```

The output contains a semantic definition list with the label and value. React DOM is used by this example, not a declared UI peer.

### Optional shared dashboard preferences

The authorized module renderer forwards normalized presentation preferences from the
admin scope. The logo is a host-served static local asset. Configured time zone sets the
initial costing date; its validated query still selects an explicit historical date.
Metric/US customary presets prioritize choices in new ingredient forms only; saved
ingredient measurement and compatibility rules remain authoritative. The recipe reader
supports both 3 × 5 and 4 × 6 landscape index cards. Existing binders and callers that omit
the new optional props retain their previous behavior. See [shared configuration](../dashboard/README.md#declarative-setup).
