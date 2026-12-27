# Culina

Culina is a standalone TypeScript toolkit for building food-business management software. It provides reusable inventory, purchasing, recipe, costing, publication, authorization, database and React UI modules.

Culina is a library, not a hosted service or a complete application. Integrators supply authentication, database connections, application routes, business settings and deployment infrastructure. No particular application is required to build or test Culina.

## Try the dashboard

[Deploy the interactive demo on Vercel](apps/demo/README.md) from this repository. The public sandbox uses fictional data in memory. An optional connected build adds the authenticated starter dashboard with a dedicated PostgreSQL installation.

### Persistent Vercel starter (private preview)

For a real sign-in flow, use the [standalone starter](starter/README.md#vercel-deployment-from-a-private-export). After the starter smoke tests pass, Culina CI saves a private `culina-starter-<commit>` artifact for 14 days. Extract the artifact and its `culina-starter.tgz` into a new private repository. Import the extracted root into Vercel. All nine packages are included.

This is an operator-assisted installation. Database provisioning, GitHub registration, owner verification and secret configuration still require an operator. [Issue #65](https://github.com/SaberSams/culina/issues/65) tracks the browser-only installer and fresh-account verification. The public demo remains separate.

## Requirements

- Node.js 22.14 or newer on the 22.x line, or Node.js 24 and newer (per the workspace engine declaration).
- npm with workspace support; ESM imports and TypeScript declarations.
- PostgreSQL for persistent operations (CI verifies PostgreSQL 17).
- React 19 for UI components and the costing calculator.

## Packages

All names use the `@sabersams/culina-` prefix. Import only documented package entry points; do not import from `src` or `dist`.

| Package                               | Purpose                                                      |
| ------------------------------------- | ------------------------------------------------------------ |
| [core](packages/core/README.md)       | Exact measurement conversions and formatting                 |
| [auth](packages/auth/README.md)       | Verified identity mapping and role policy                    |
| [admin](packages/admin/README.md)     | Feature configuration and server guards                      |
| [db](packages/db/README.md)           | Isolated PostgreSQL installation and runtime queries         |
| [kitchen](packages/kitchen/README.md) | Ingredients, stock, counts, recipes, suppliers and receiving |
| [catalog](packages/catalog/README.md) | Reviewed public listings and market schedules                |
| [costing](packages/costing/README.md) | Ingredient costs, planning and production                    |
| [ui](packages/ui/README.md)           | React dashboard and workflow components                      |

The [dashboard workspace](packages/dashboard/README.md) is an unreleased, private ninth package for shared administration composition. It is not part of the current eight-package release set; see the [architecture decision](docs/decisions/004-dashboard-package.md).

## Install

Packages are distributed through restricted GitHub Packages, not the public npm registry. Configure registry access and select a reviewed, available package set as described in the [release guide](docs/releases.md). Keep internal peer packages on the same exact release. The workspace manifests carry a development placeholder version; staged archives carry the actual release version.

For a minimal measurement example, after installing the core package:

```js
import { toBaseQuantity } from "@sabersams/culina-core/units";

console.log(toBaseQuantity("5", "lb")); // "2267.96185" grams
```

For persistent workflows, follow the [database setup](packages/db/README.md) and [kitchen integration](packages/kitchen/README.md) guides before exposing any application operations.

The 0.2.0 release was prepared from the 0.1.0 baseline; the [main publication workflow](https://github.com/SaberSams/culina/actions/runs/51392816930) completed successfully. Verify exact versions with authorized registry access before adopting them. See [release and upgrade notes](docs/release-0.2.0.md) before upgrading.

## Develop and verify

From a clean checkout with repository access (use a Git client that supports SHA-256 repositories):

```sh
git clone https://github.com/SaberSams/culina.git
cd culina
git switch dev
```

Then install and verify:

```sh
npm ci --ignore-scripts
npm run check
```

This runs ESLint, Prettier, TypeScript, build, Node tests and isolated packed-package checks. CI additionally tests concurrent sessions against disposable PostgreSQL 17. No application checkout, production credentials or live database is required. See [verification](docs/verification.md) for focused tests, the PostgreSQL concurrency gate and limitations of the test suite.

## Documentation

- [Architecture](ARCHITECTURE.md)
- [Security policy and role permissions](SECURITY.md)
- [Public API reference](docs/api.md)
- [Business configuration](docs/business-configuration.md)
- [Database model and migration policy](docs/database.md)
- [Inventory and count workflows](docs/inventory.md)
- [Transactions and reliability](docs/transaction-hardening.md)
- [Verification](docs/verification.md)
- [Contributing](CONTRIBUTING.md)
- [Versioning and release process](docs/releases.md)
- [Maintenance roadmap](ROADMAP.md)

## Standalone reference

Run the [standalone reference dashboard](reference/README.md) to exercise the packed packages with synthetic records and disposable storage.

## Optional standalone food-business starter

Build the workspace and run `npm run starter:export -- ../my-food-business` to create a separate Next.js project with versioned local package archives and its own generated lockfile. See the [starter guide](starter/README.md) for isolated database initialization, GitHub OAuth, deployment and coordinated upgrades. The private ninth package is not yet published; the exporter does not publish or deploy anything.

## License

Culina, including its dashboard, demo and starter, is licensed under the [Apache License, Version 2.0](LICENSE). Each package archive and the exported starter include a copy of the license. Third-party dependencies retain their own licenses.
