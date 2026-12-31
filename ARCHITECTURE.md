# One application per food business

The [template decision](docs/decisions/007-single-app.md) supersedes the old workspace distribution plan. The repository has one private npm manifest, lockfile, Next configuration, route tree and production build. A template copy owns its deployment and data.

| Responsibility | Source |
| --- | --- |
| Public pages and styles | [app](app) and [theme presets](lib/public-theme.ts) |
| Staff pages and owner controls | [app/admin](app/admin), [host](lib/host.ts), [dashboard](lib/dashboard) and [UI](lib/ui) |
| Identity and permissions | [Neon server adapter](lib/auth.ts), [account mapping](lib/membership.ts), [authorization](lib/access.ts), [request policy](lib/admin/index.ts) |
| Storage selection | [deployment settings](lib/deployment.mjs), [runtime](lib/runtime.ts), [database adapters](lib/storage.ts) |
| Domain logic | [kitchen](lib/kitchen), [catalog](lib/catalog), [costing](lib/costing), [units](lib/core) |
| Installation | [operator commands](scripts), [database](lib/db) and [migrations](scripts/migrations) |

## Follow a recipe

The same recipe card supplies the kitchen dashboard and the evidence checked before publishing a menu item. A market listing describes a sales venue and date. Stock transactions use the primary kitchen location. Disabling the catalog hides its public pages while retaining data needed for production.

A clean build initializes a new in-memory PGlite database, populates it through the same domain services and writes a compressed snapshot in the ignored `.sample` directory. The build never contacts a business database. Each example worker loads this snapshot read-only. The example role cannot dispatch writes or access owner settings.

Persistent requests use a restricted PostgreSQL connection. Each private operation verifies the Neon session and active local membership, then checks permissions for the enabled module. Settings edits and stock mutations recheck ownership within their transactions. Public requests read only approved views. A missing setting, expired session, disconnected database or mismatched installation grants no fallback access.

## Customize one layer

For a bakery redesign, edit the public shell and stylesheet or add a preset. Preserve the typed public data projection and keep server adapters outside browser components. Use `/admin/settings` for branding, hours, content, access and module choices. See the [module registry](docs/module-registry.md) and [theme guide](docs/public-themes.md).
