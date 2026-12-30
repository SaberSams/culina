# Culina

Culina is a self-hostable Next.js application for managing inventory, purchasing, recipes, costing, production, public menus and market schedules. One repository supplies the application and its internal TypeScript workspaces. Each installation uses its own PostgreSQL database, GitHub OAuth app, origin and business settings.

## Deploy on Vercel with Neon

**Starting a new business site?** The experimental [guided installer](docs/guided-deployment.md) takes owners from **Deploy with Vercel** through Neon selection and GitHub sign-in to a suggested storefront theme. An operator must register and host the installer first. Its initial clone serves a static holding page. For an ordinary Git import, select `starter` as the Vercel root.

[Run managed installation in GitHub Actions](docs/managed-installation.md) to prepare an existing Neon database and configure Production without local credential files. Choose `install` for an empty database or `connect-existing` if you already completed `setup:neon`. Redeploy, then authorize your first GitHub sign-in. The workflow requires a protected GitHub environment and provider access.

## Run the platform

From the repository root, install public dependencies and compile the persistent application.

```sh
npm ci --ignore-scripts
npm run platform:build
```

**Already connected Neon?** After installing dependencies, run `npm run setup:neon` locally to prepare the existing empty database. Follow [linked Neon setup](docs/vercel-neon.md#use-the-linked-neon-database) for the Production settings and first sign-in.

Follow the [platform guide](docs/platform.md) for local startup, operator-assisted database setup, verified ownership and [Vercel and Neon setup](docs/vercel-neon.md). Use `starter` as the Vercel root with external repository sources enabled. The standard build needs no GitHub Packages token or tarball export. Keep operator credentials outside the web environment.

[Browser onboarding](https://github.com/SaberSams/culina/milestone/4), editable business settings and coordinated upgrades are [tracked separately](https://github.com/SaberSams/culina/issues/1).

## Try the dashboard

[Deploy the separate interactive demo](apps/demo/README.md) for fictional data in memory. Reserve its optional connected build for dedicated synthetic installations.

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

The [dashboard workspace](packages/dashboard/README.md) composes shared administration and server adapters. All nine workspaces build from the same source revision.

## Internal APIs

The [API reference](docs/api.md) describes these contracts. The [legacy package guide](docs/releases.md) covers historical archive consumers. Those registry instructions do not apply to the platform.

After the shared build, this measurement example runs from the root.

```js
import { toBaseQuantity } from "@sabersams/culina-core/units";

console.log(toBaseQuantity("5", "lb")); // "2267.96185" grams
```

For persistent workflows, follow the [database setup](packages/db/README.md) and [kitchen integration](packages/kitchen/README.md) guides before exposing any application operations.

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

Build the workspace and run `npm run starter:export -- ../my-food-business` to create a separate Next.js project with versioned local package archives and its own generated lockfile. See the [starter guide](starter/README.md) for isolated database initialization, GitHub OAuth, deployment and coordinated upgrades. Exported applications maintain their own update process.

## License

Culina, including its dashboard, demo and starter, is licensed under the [Apache License, Version 2.0](LICENSE). Each package archive and the exported starter include a copy of the license. Third-party dependencies retain their own licenses.
