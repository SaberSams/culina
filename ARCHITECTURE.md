# Architecture

See the [framework decision](docs/decisions/005-framework.md) and [migration plan](docs/framework-migration.md). The persistent Next.js host lives in [starter](starter). The [demo](apps/demo) has its own build and synthetic sandbox.

The repository contains nine private ESM workspaces. The application composes these through their exports and supplies GitHub OAuth, routing, database connections and business settings. The legacy distribution pipeline stages eight packages and excludes the dashboard. An independent starter export includes all nine. Each deployed application owns its infrastructure and data.

The [dashboard integration proposal](docs/decisions/003-dashboard-contract.md) maps existing components to modules and defines host responsibilities. The [shared dashboard package decision](docs/decisions/004-dashboard-package.md) builds on that contract without changing the current release set.

## Package boundaries

| Package | Internal peer dependencies | Responsibility                                    |
| ------- | -------------------------- | ------------------------------------------------- |
| core    | None                       | Units and exact decimal conversion                |
| auth    | None                       | Provider identities and permission rules          |
| admin   | auth                       | Feature, navigation and server boundary helpers   |
| db      | None                       | Database adapters and operator-only migrations    |
| catalog | auth                       | Publication approval and listing helpers          |
| kitchen | core                       | Transactional food-business operations            |
| costing | core, catalog, kitchen     | Estimates, price history, planning and production |
| ui      | core, kitchen              | React presentation and callbacks                  |
| dashboard | ui, admin, catalog, costing | Shared presentation and server composition facade |

The optional [UI modules entry](packages/ui/README.md#dashboard-modules) composes admin, catalog and costing on the server. It requires those additional peers and React DOM. Its client controls receive authorized view data and a server action. The ordinary UI root remains independent of the optional server peers.

Costing, UI and dashboard also declare React 19 as a peer. Dependencies are declared in each package manifest. Public entry points are listed in the package READMEs and package.json export maps.

## Runtime boundaries

- **Application integration:** verify provider sessions, resolve identity and business connection, authorize reads and mutations, map input to domain calls and invalidate affected caches after commit.
- **Server:** keep database connections, migration functions, private inventory, source recipes, price histories and listing approval records off the browser.
- **Browser:** use the unit utilities, kitchen calculation/validation subpaths and React components with intentionally selected display data. Do not bundle the database, catalog persistence or admin filesystem audit.
- **Publication:** explicitly review drafts, then project approved public fields. Source recipes, costs, private photos and evidence do not belong in a public payload.
- **Operations:** run initialization, provisioning and upgrades with separate operator credentials, not a public route.

## Isolation and consistency

See [security policy](SECURITY.md) for a role matrix and the host’s responsibilities. See [API reference](docs/api.md) for return and error contracts.

Each independent installation owns a dedicated PostgreSQL database and public schema. The configured primary stock location is not a tenant boundary. The database driver and trusted application must enforce isolation. Kitchen's owner checks use active GitHub-backed manager accounts; the general auth utilities also recognize Google identities but do not provision or authenticate them.

Multi-statement kitchen writes use one leased client and transaction; locks protect active owner status, selected stock location and affected rows as appropriate. Database migrations have their own ledger and advisory locks. See [database](docs/database.md) and [transaction behavior](docs/transaction-hardening.md).

Use synthetic fixtures and disposable databases to verify changes. External application acceptance tests may supplement, but do not replace, Culina's own verification.
