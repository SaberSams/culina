# Verification

Culina checks run from its own workspace with synthetic data. Use Node.js 22.14+ (22.x) or 24 and newer.

| Command                   | Coverage                                                                    |
| ------------------------- | --------------------------------------------------------------------------- |
| `npm ci --ignore-scripts` | Reproducible dependency install                                             |
| `npm run lint`            | ESLint                                                                      |
| `npm run format:check`    | Prettier for maintained files                                               |
| `npm run typecheck`       | Strict TypeScript workspaces                                                |
| `npm test`                | Builds all packages and runs Node tests, including PGlite integration tests |
| `npm run test:package`    | Builds and checks isolated tarball consumers                                |
| `npm run check`           | Combined local gate                                                         |

Package checks validate exports, declarations, artifact file lists, installation outside the workspace and targeted execution/rendering. Review tests in [tests](../tests) and scripts in [scripts](../scripts).

The [CI workflow](../.github/workflows/ci.yml) also runs `scripts/check-postgres.mjs` against disposable PostgreSQL 17 with independent connections. Reproduce using a dedicated empty local service with database `culina_ci`, user `postgres`, password `disposable-ci`, and its mapped port in `CULINA_CI_PORT`. Never target a live database. With the disposable service running, use:

```sh
CULINA_CI_PORT=5432 node scripts/check-postgres.mjs
```

Replace 5432 with the actual mapped local port.

## Operator initialization

Run `node --test tests/initialization.test.mjs tests/readiness.test.mjs` after the shared build. The [operator tests](../tests/initialization.test.mjs) simulate different databases with the same name, reject URL overrides and verify legacy and bound access.

Both PostgreSQL host modes run the [restart fixture](../tests/fixtures/starter-setup.mjs) in new processes. Stop after each committed stage, roll back provisioning before commit, reject a changed ID, owner or input profile, remove a required grant and race two retries. Verify that the runtime cannot overwrite checkpoints or read the initial owner. Check that a revoked owner remains inactive and that the setup, membership, stock and import rows remain unique. A second installation exercises first binding and explicit legacy import with historical data. The running host also rejects a changed ID on a warm worker. Use only the disposable service described above.

## Provider rehearsal

Run `node --test tests/managed-install.test.mjs` for the [managed workflow](managed-installation.md). Offline provider doubles verify request destinations, role selection, explicit dispatch, fresh deployment checks, redaction, partial writes and conflicts. The PostgreSQL job runs both app formats against a new and an existing installation, simulates runner loss after creating roles and configuring storage, rejects a different owner and target, and verifies a separate pending authorization. On disposable provider projects verify actual API fields and permissions, environment restrictions, sensitive variable comments, repeated dispatches, active revision and end-to-end sign-in before using real data.

After `npm run build`, run `node --test tests/neon-integration.test.mjs tests/provider-deployment.test.mjs tests/platform-deployment.test.mjs tests/starter-deployment.test.mjs`. The [synthetic settings](../tests/fixtures/providers.mjs) exercise the offline operator command, a mismatched compute with identical database names, verified TLS options, Production-only settings, stale integration aliases and a credential-free preview. No network or provider account is required for these tests.

The [Neon tests](../tests/neon-integration.test.mjs) exercise matching and conflicting aliases, TLS normalization, private profile retries, occupied databases, grant rollback and role collisions. The [PostgreSQL fixture](../tests/fixtures/neon-bootstrap.mjs) runs in both hosts. Only the connection factory redirects to loopback. It provisions roles, interrupts after commit, resumes from disk and verifies hosted readiness and separate owner authorization. Verify actual role creation, provider synchronization, variable scopes, transport and credential rotation separately on a disposable provider installation.

Both [persistent application checks](#persistent-application-checks) run the command, test a GitHub `access_denied` callback before first ownership and check for an empty account table, unused claim and cleared state cookie. They exercise operator-owned and administrator-owned disposable databases with distinct restricted logins. Follow the [provider checklist](vercel-neon.md#capacity-and-remaining-verification) for the remaining live checks. Fixtures cannot confirm consent dialogs, actual variable assignments, branch creation or deletion.

## Verified first owner

Run `node --test tests/initialization.test.mjs tests/installation.test.mjs tests/starter-deployment.test.mjs` after the shared build. Verify that setup migration 002 preserves a bound account and that changing only the installation UUID invalidates state and sessions.

In both [persistent application checks](#persistent-application-checks) use the synthetic GitHub provider. Before authorization, expect `claim`, a blocked normal start and zero accounts. Check wrong identity, altered state, a different installation, expiry, replacement, disabled membership and attempts started before issuance. Race two verified callbacks. Require one owner, one session, one consumption, two revoked authorizations and no session on replay. Confirm the runtime cannot read claim history or change the binding. After suspension, repeat setup and sign-in and verify the account stays inactive.

## Installation readiness

After the shared build run `node --test tests/readiness.test.mjs tests/installation.test.mjs`. The [readiness tests](../tests/readiness.test.mjs) reject previews and malformed settings before connecting. They also verify transaction order, target mismatches, history classification, fixed messages, rollback and connection disposal. The installation tests use disposable PGlite storage to distinguish incomplete, newer and altered ledgers.

Both [PostgreSQL host checks](../scripts/check-starter.mjs) exercise the [startup command](platform.md#check-installation-readiness) on an empty target, a partially installed core, a fresh install and a legacy upgrade. The fresh fixture defaults the runtime login to read-only, simulates an unavailable endpoint, changes grants, activation, history and owner availability with the operator and restores each change. Check exit status, output stream, redaction and recovery to `ready`. The fixture changes belong only on the disposable service.

## Guided owner setup

Run `node --test tests/onboarding.test.mjs` after the workspace build. Check the upgrade from configuration 003, interrupted refresh, failed insert, rejected replay, suspension, wrong installation, stale tabs and independent settings edits. The [host rehearsal](../scripts/check-onboarding.mjs) runs in both persistent application checks. It opens each step in a second owner session, races two saves and verifies that another installation stays unchanged. Confirm signed-out visitors, other roles and disabled accounts receive no settings or form.

With Chromium, check the business, theme and module screens at 320, 390, 640, 820 and 1280 CSS pixels. Verify the accessibility tree, named fields, keyboard skip link, visible focus, arrow-key theme selection, 44-pixel targets, reduced motion and horizontal fit. Check a physical touch device and spoken feedback separately.

## Persistent application checks

Use a clean, disposable checkout without local environment files. After the root installation and shared build, point `CULINA_CI_PORT` only at the disposable loopback PostgreSQL service described above. The script creates synthetic roles and databases and drops its own test databases afterward. Never supply real credentials.

```sh
CULINA_CI_PORT=5432 node scripts/check-starter.mjs --platform
CULINA_CI_PORT=5432 node scripts/check-starter.mjs
```

The first mode type-checks and builds the actual source host using the root dependencies. The second verifies the independently exported archive, its license, Vercel commands, private copies of the nine local packages and locked install. Each mode builds once without business credentials, then starts two processes with distinct origins, OAuth sessions, restricted database users and synthetic profiles. Both must pass the same checks for missing schema, operator setup, upgrades, grants, inventory writes, public projections, private routes, cross-session denial, revocation and drift. The source run writes normal Next build output under `starter`. The export runs outside the checkout.

Run `node --test tests/request-policy.test.mjs tests/starter-deployment.test.mjs tests/configuration.test.mjs` after building. The [request matrix](../tests/request-policy.test.mjs) reuses one host across changes in access and checks navigation, metrics, direct reads, photos and every command. Verify denied calls have no protected reads, writes or invalidation. The synthetic provider suite checks expiry, revocation, changed subjects and isolation when a key and origin are reused. Two disposable databases exercise publication, withdrawal, hidden production dependencies and reactivation.

In GitHub Actions both starter modes run the [responsive layout and accessibility checks](#responsive-layout-and-accessibility). For a local run set `CULINA_CHROME` to the Chromium executable. HTTP checks reuse a cookie after manager and employee changes and after revocation, including private photo responses and stale direct URLs.

The [configuration suite](../tests/configuration.test.mjs) exercises fresh, pre-settings and adopted databases, interruption, failed commits, rejected changes, denied grants, two installations, historical data and invalid snapshots. It checks that a visibility change cannot hide a broken store or activate production over incompatible dependencies. After a disable, upgrade and re-enable cycle it compares recipe cards, stock history, prices, listings and a cancelled batch with its original references.

Both PostgreSQL smoke modes initialize one empty installation and upgrade a second with a historical location. [Two restricted sessions](../tests/fixtures/starter-storage.mjs) race different screen selections at the same revision. Expect one winner, one conflict, one refresh and the same pool. The [host check](../scripts/check-starter.mjs) verifies that production still has market and product choices while catalog and costing routes are denied and listings disappear from public pages. Restoring the original selection in one installation leaves the other hidden. Each audit contains the import, winning edit and restoration. The running host must recover the approved listings and keep the edited branding.

The provider and local servers are synthetic. This gate cannot prove managed Git import, TLS negotiation, a live OAuth registration, custom domains or a successful promotion. A failure leaves the existing installation untouched. Keep the previous application revision while correcting the failing path.

## Focused verification

After building the workspaces, run `node --test tests/module-registry.test.mjs tests/configuration.test.mjs tests/installation.test.mjs`. These suites check the [registry](module-registry.md) against host services, routes, commands, roles and all 64 supported screen selections. Synthetic graphs cover missing targets, duplicate entries, cycles and shared transitive dependencies. The packed admin check in `npm run check` also bundles the registry for a browser with tree shaking disabled and requires a single input with no imports.

After `npm run build`, run individual suites with Node’s test runner, for example:

```sh
node --test tests/database.test.mjs tests/transaction.test.mjs
node --test tests/kitchen.test.mjs tests/costing.test.mjs
```

Core unit and parity tests cover exact decimal conversions. Admin and catalog tests cover permission policy and public projections. Database and kitchen tests use disposable PGlite databases for migration, transaction, authorization, receipt, count and recipe regressions. Release tests verify channel and candidate gates; packed package checks validate the eight release packages and the private dashboard scaffold outside the workspace. The dashboard check compiles a consumer contract, verifies scoped rendering and denied actions, checks the two synthetic shell profiles and seven HTTP routes, bundles the presentation and stylesheet exports, and blocks server resolution in a browser bundle. It also runs both reference installations using the packed shared shell, covering all seven modules, disabled direct routes/commands, invalid and replayed movements/receipts, public catalog approval and revision changes, incomplete costing, and persisted refresh. The browser checks additionally scale a recipe preview and verify print styles hide shell navigation and generate a single configured 5 × 3 or 4 × 6 inch PDF for each short seeded recipe. It validates configuration defaults and rejection cases, role and feature restrictions, distinct route namespaces, numeric locale formatting, preferred unit selections, loaded logo assets and contrast for the full truck and reduced bakery profiles. With `CULINA_CHROME`, it checks 390/820/1280 CSS pixel layouts, active paths, no horizontal overflow, navigation contrast, tap targets and keyboard/skip-link focus. The independent PostgreSQL race test adds coverage that a single PGlite connection cannot supply.

There is no configured percentage coverage threshold or project-wide end-to-end web application suite. Do not interpret a passing local check as evidence of PostgreSQL concurrency, live deployment, registry publication or application security.

For documentation changes, verify local links, public import paths against manifest exports, example output, and command names against package scripts. A successful build does not guarantee correctness of an integrating application's session or driver wiring.

The [standalone reference environment](../reference/README.md) installs all eight local archives and exercises two fictional installations. Run `npm run test:reference` and set `CULINA_CHROME` to enable the real browser layout checks.

## Public page settings

For [storefront themes](public-themes.md), run `node --test tests/business-settings.test.mjs tests/public-theme.test.mjs tests/configuration.test.mjs` after the workspace build. Check all five presets with minimal and full content, long names, missing images, empty listings, branding overrides and invalid presentation input. The disposable database test switches twice, restores Classic and repeats the operator upgrade after each change. It compares saved settings, image bytes, audit history, operational records and the approved market.

Both source and export checks exercise signed changes, stale submissions, preview isolation and the live home, menu and schedule. Browser fixtures include a 100-character name, published details, custom branding and both images.

After building the workspaces, run `node --test tests/public-pages.test.mjs tests/public-theme.test.mjs tests/catalog.test.mjs tests/configuration.test.mjs`. Check the [owner workflow](business-configuration.md#menu-schedule-and-navigation) with multiple products and same-day stops. The tests cover stale and missing approvals, changed evidence, archived recipes, clock changes, exact local closure, the next eligible date, denied reads, revision conflicts, upgrade and refresh paths.

Both persistent application checks preview and publish a reordered menu and schedule, hide one page, withdraw both and verify that the second installation keeps its links. They check private URLs, forged changes, stale confirmations and cache headers.

## Responsive layout and accessibility

Use synthetic profiles and disposable databases. Set `CULINA_CHROME` and run `npm run check` for the packed dashboard, then run both platform checks described above. The [browser runner](../reference/browser.mjs) checks the full and reduced dashboard profiles, and the [host checks](../scripts/check-starter.mjs) cover the storefront and owner routes. The review widths are 390, 820 and 1280 CSS pixels plus 640 and 320 for the horizontal space available at 200% and 400% zoom on a 1280-pixel window.

| Route and role | Finding and regression check |
| --- | --- |
| Home, menu and schedule, visitor and owner preview | Repeated navigation blocked a direct keyboard jump. Tab to **Skip to content** and press Enter. Focus reaches the only main landmark after the navigation. The preview matrix covers Classic and the five presets on all three pages. |
| Dashboard, signed-in user | Navigation previously sat inside the main landmark. Check the bypass, one named level-one heading, labeled navigation, the current destination and horizontal page overflow. |
| Inventory and purchasing, owner | Wide tables lacked a consistent keyboard entry. Tab to a named region and scroll with the arrow keys. Editing a package or supplier now focuses the editor heading without forced smooth scrolling. Clearing or cancelling returns to the original button when it remains available. Closing the ingredient editor returns to the list heading. |
| Settings, owner | Generic confirmations were hard to distinguish. Review the profile, modules, account and image labels. Check the profile jump, website fields, menu and schedule selection with Tab and Shift+Tab, and the focused success or conflict message after a save. |
| Settings and sign-in, signed out | Denied settings show no owner controls. Sign-in failures provide an alert. Check the first visible keyboard action on each screen. |

Chromium checks computed accessibility roles and names, visible focus, selected foreground and background pairs at 4.5:1 or higher, and target sizes on navigation and editor controls. It emulates reduced motion and checks for running animations after load. Wide tables may scroll independently. The document should fit the viewport.

### Hands-on review

Record the revision, browser, operating system, assistive technology, width, zoom, action, expected result, observed result and retest in the PR. Use a keyboard alone, then a screen reader such as NVDA or VoiceOver. Navigate by landmarks, headings, forms and table headers. Listen for the business name, image descriptions, price and availability, event time zone and address. Confirm that draft and live content are distinguishable, notices are announced and reverse navigation works without a trap. Try actual browser zoom at 200% and 400%, reduced motion and a physical touch device.

Width emulation cannot verify browser zoom controls, touch accuracy or clipping on every device. A computed accessibility tree cannot establish spoken output, announcement timing or human keyboard usability. Report any unperformed checks separately and avoid claiming conformance from automated results alone.
