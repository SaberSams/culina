# @sabersams/culina-db

Private PostgreSQL package for Node.js. Each installation owns a dedicated database and the public schema. No connection URL, credentials, application seeds or automatic install hooks. The caller is a trusted migration operator.

## Fresh installation

1. Supply a database with a transaction callback. PGlite supports this directly. For PostgreSQL, lease one connection and use dedicatedClient with exec for trusted multi-statement SQL and query for parameterized statements. Never use pool-level query routing. Release the lease in a finally block and discard it after errors.
2. Call initialize(db) explicitly. It installs a neutral baseline, a single writable location policy and an independent checksummed ledger. No users or locations exist yet.
3. Call provision(db, { ownerGithubId, locationId, locationName }) from an operator-only process. Use the verified numeric GitHub provider subject as text. Provisioning is supported only for the fresh installation path. Use a lowercase location slug. Subsequent matching calls preserve edits. Conflicts or disabled owners fail closed. Do not expose provisioning as a public route.

The platform uses `provision(db, { ownerGithubId, locationId, locationName, deferOwner: true })` inside its operator checkpoint. This reserves stock once and leaves membership empty. Any existing location or account conflicts in this mode. The platform must complete operator authorization and verified GitHub sign-in separately. Resume through the platform command after interruption. Other callers can omit the flag to keep the original behavior.

## Existing installation

Use initialize(db, { kind: "adopt", locationId, prepare }) only inside a host-specific adapter. The caller must ensure its original migration history is verified and coordinated before adoption. Culina calls prepare only on the first adoption (no ledger entries); it is not rerun after installation. The prepare callback removes superseded constraints and triggers in the same transaction on first adoption. It must never commit. The schema must already be at the agreed baseline. New stock writes require the selected active location. Legacy locations, balances and receipts remain intact.

PostgreSQL advisory locks serialize cooperating callers. Verification creates a temporary comparison schema under a savepoint, checks public table and view definitions, columns, ACLs, constraints, indexes and user triggers, then rolls the comparison schema back. The operator needs CREATE on the database. Extra application tables, differing grants or missing objects can block adoption. This comparison does not audit external roles, policies or live business data. No unrelated tables belong in this database.

The first ledger entry covers baseline.sql and 001.sql; the second covers 002.sql. Freeze applied files. Future migrations must append versions with explicit upgrade tests. An exception rolls back all work in the transaction. A connection loss at commit requires inspecting the ledger before retrying.

## Application-specific migrations

Pass a new single-use pool to `withDatabase(pool, work)`. The host validates its deployment target and supplies credentials. Await all transactions inside the callback. The helper discards the leased client and ends the pool even after a failed connection. Keep long-lived application pools separate.

Use `migrateApplication(db, {schema, lockKey, sources, dryRun, seed})` for trusted, ordered SQL files starting at 001. Keep the original advisory lock and schema for existing installations. The schema selects the ledger only. The SQL search path starts in public, so qualify application tables outside public. Avoid transaction control statements and nontransactional DDL. The runner verifies the recorded prefix including names and checksums before applying new entries. Dry runs list pending files and roll back ledger setup without running application SQL or seeds. Real runs execute the optional idempotent seed on every invocation in the same transaction. Rehearse on disposable copies before upgrading. Restore the previous package and manifests before adoption, or restore a verified database snapshot if a committed migration is incompatible with older code.

Use `inventoryAt(session, locationId)` only in authorized server code. Bind a business-specific connection and location. An absent balance returns null. The location filters balances within one database and is not a security boundary between businesses.

## Public imports and migration isolation

Keep application queries and connection helpers on the root entry. Move operator imports and their types to the migration entry.

```ts
import {
  dedicatedClient,
  inventoryAt,
  withDatabase,
  type Database,
  type Session,
  type InventoryRow,
} from "@sabersams/culina-db";
import {
  initialize,
  provision,
  initializeModules,
  migrationManifest,
  migrateApplication,
  type Setup,
  type Provisioning,
  type MigrationSource,
} from "@sabersams/culina-db/migrations";
```

Keep the second import in operator scripts only. Supply a separate PostgreSQL or Neon migration pool there. Keep elevated credentials out of the application environment. For older installations that imported migration functions from the root, update operator imports when upgrading. Roll back package pins, lockfile and matching imports together.

Edit the original files under `packages/db/sql`. The workspace build and typecheck generate separate ignored SQL and checksum modules with normalized LF endings. Run `npm run build` before packing. The published package needs no SQL files. Host-specific migration sources remain the caller's responsibility.

## Inventory integrity migration 002

Run `initialize` against a disposable copy before upgrading an existing fresh or adopted database. The original 001 checksum is unchanged; 002 adds validated numeric constraints to stock balances, transaction quantities, barcode snapshots, physical-count rows and receipt quantities. Unknown balances and historical missing before/entered quantities remain nullable. Negative movement deltas remain valid. Existing invalid data blocks the entire migration; investigate and correct it explicitly before retrying. A successful upgrade with pending migrations returns `"upgraded"`; later runs return `"unchanged"`. Rollback of a committed upgrade requires a verified snapshot or a reviewed forward migration.

The server-side kitchen package checks the authenticated actor's active owner role and the configured primary stock location at mutation time. The host must derive the actor from its verified session, never a request body. Dedicated business connections remain the tenant boundary; a caller with arbitrary SQL credentials is trusted and is not authenticated by these checks.

## Managed module storage

Keep `initialize`, `provision` and `initializeModules` in an operator process. Use the same trusted installation settings during deployment and server startup. A fresh setup runs those functions in order. For an existing database, first verify or upgrade its core with the original setup mode. Skip initial provisioning. Each operation is a separate transaction.

Use `installationPlan(config)` from `@sabersams/culina-db/installation` to validate the location, enabled modules and operations schema without I/O. Include overview exactly once. Use a dedicated lowercase schema name starting with a letter and containing only letters, digits and underscores, up to 63 characters. Public, system schemas and the pg_ prefix are reserved.

| Enabled screen                             | Additional managed storage                 |
| ------------------------------------------ | ------------------------------------------ |
| Overview, inventory, purchasing or recipes | None                                       |
| Catalog                                    | listings                                   |
| Costing                                    | ingredient_prices                          |
| Production                                 | listings, ingredient_prices and production |

The operator calls `initializeModules(db, config)` after the primary location is active. It returns applied migration names in dependency order. An empty list means nothing changed. The first optional installation creates its own schema and culina_modules ledger. An existing schema must already have a compatible ledger. Never point this installer at a host-managed schema or a migrateApplication ledger. See [deployment and rollback](../../docs/database.md#managed-module-deployment).

At server startup, call `checkInstallation(session, config)` from the installation entry with the runtime account. It reads the core history, relation names, active stock location, module checksums and required module columns. Missing or inconsistent storage rejects startup. This check does not verify all write permissions or replace the operator's structural comparison. Keep the server unavailable until the operator resolves the mismatch.

The installation entry also exports `InstallationError`. Its `state` distinguishes a missing migration suffix (`partial`), inconsistent history, relations or location (`drifted`) and unsupported versions or module storage types (`incompatible`). Invalid arguments and database driver exceptions remain separate. Handle them as failures and keep all exception details private.

## Disposable local example

From the Culina workspace after building, use its PGlite development dependency to verify fresh setup without connecting to a live database.

```js
import { PGlite } from "@electric-sql/pglite";
import { initialize, provision, initializeModules } from "@sabersams/culina-db/migrations";
import { checkInstallation } from "@sabersams/culina-db/installation";

const db = new PGlite();
try {
  console.log(await initialize(db)); // "installed"
  console.log(
    await provision(db, { ownerGithubId: "12345", locationId: "kitchen", locationName: "Kitchen" }),
  ); // "created"
  const config = { locationId: "kitchen", modules: ["overview", "catalog"], schema: "ops" };
  console.log(await initializeModules(db, config)); // ["catalog-001"]
  console.log(await initializeModules(db, config)); // []
  await checkInstallation(db, config);
} finally {
  await db.close();
}
```
