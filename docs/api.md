# Application interfaces

The template builds from source. Use the local modules below when customizing a copy.

| Task | Where to start | Invariant |
| --- | --- | --- |
| Change the website | [Public shell](../app/public-shell.tsx), [themes](public-themes.md) | Render only the reviewed [public projection](../app/store-page.tsx). |
| Add a screen | [Registry](module-registry.md), [dashboard](../lib/dashboard) | Check module activation and role on the server for every operation. |
| Add a staff member | [Owner controls](../lib/owner.ts), [membership](../lib/membership.ts) | Verify a branch user UUID and link one actor. |
| Change sign-in | [Neon server adapter](../lib/auth.ts), [handler](../app/api/auth/%5B...path%5D/route.ts) | Keep the provider on the server, enforce the exact origin for mutations and check current membership. |
| Edit a recipe or inventory rule | [Kitchen](../lib/kitchen), [inventory](inventory.md) | Preserve transaction, stock and actor checks. |
| Update a listing | [Catalog](../lib/catalog), [publication rules](business-configuration.md) | Recheck approval and ingredient evidence on public reads. |
| Change storage | [Runtime](../lib/runtime.ts), [schema](database.md) | Use a separate database and restricted login per business. |

Only server handlers should choose a database or interpret a verified identity. A client component may receive presentation data. Keep credentials, SQL clients, actor authority and unfiltered records on the server.
