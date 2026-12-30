# Database model

Culina uses a dedicated PostgreSQL database per installation. The authoritative schema is in [packages/db/sql](../packages/db/sql).

| Domain              | Key tables                                                                                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access and location | `manager_accounts`, `locations`, `culina_stock_location`                                                                                                                                  |
| Stock               | `ingredient_catalog`, `inventory_balances`, `inventory_transactions`                                                                                                                      |
| Counting            | `barcode_packages`, `inventory_count_sessions`, `inventory_count_scans`, `inventory_count_manual`, `inventory_count_applied`                                                              |
| Purchasing          | `suppliers`, `supplier_ingredients`, `ingredient_supplier_preferences`, `purchase_orders`, `purchase_order_items`, `purchase_order_events`, `purchase_receipts`, `purchase_receipt_items` |
| Recipes             | `recipe_cards`                                                                                                                                                                            |

The schema is installed by `initialize` from `@sabersams/culina-db/migrations`, then a fresh installation is provisioned explicitly by an operator. Migration 001 installs primary location constraints on the neutral baseline. Migration 002 adds quantity constraints. Migration 003 adds balance revisions and records the opening state of each count. The ledger `culina_schema_migrations` records versions, checksums and origin. Applied migration files are immutable.

Use fresh installation for an empty public schema. Adoption is an integration-specific operation for existing compatible data; it requires a trusted preparation callback, prior ledger verification and structural equivalence. Do not provision a fresh owner into an adopted database. See the [database package](../packages/db/README.md) for actual APIs and rollback rules.

Optional application-specific migrations use `migrateApplication` with a separate ledger schema and advisory lock. Keep custom application migrations and seeds separate from Culina-managed storage. Rehearse every upgrade against disposable copies and take a verified backup before a production change.

## Operator checkpoints

The [platform operator](../starter/scripts/initialize.ts) uses a separate [setup migration](../starter/scripts/setup/001_installation.sql) with the application migration helper and lock `(1129663561, 30)`. Its independent ledger is `culina_setup.schema_migrations`. The singleton in `culina_setup.installation` pins the UUID, database and both logins. Only the operator can write it directly. The runtime can select the ID, stage, database, runtime login, pending flag and current attempt ID. It cannot read the initial owner, operator login, setup ledger or temporary profile digest. Include this schema in backups.

Each transition takes the core transaction lock before reading the checkpoint. A separate runtime transaction must see the operator's random advisory lock held in the same database. The operator compares logins and effective privileges before applying changes. Fresh setup commits the core, provisioning and import, then storage and grants in separate steps. The initial settings digest expires at the import commit. An upgrade keeps the existing atomic installation path and records `installed` in that transaction. Only verification through a second read-only connection can advance the checkpoint to `ready`.

[Setup migration 002](../starter/scripts/setup/002_owner_claim.sql) preserves prior accounts and marks a legacy `core` checkpoint as pending. Fresh initializations reserve stock through `provision` with `deferOwner`. Storage verification can finish with no accounts. Application readiness stays at `claim` until the operator issues an authorization and the selected owner completes [GitHub sign-in](platform.md#configure-an-installation).

The operator records the installation, numeric subject, issuing login and issue and expiry times in `culina_setup.owner_claims`. Reissuing revokes the prior unused row in the same transaction. The restricted runtime can only complete this step through `culina_setup.accept_owner`. This fixed-search-path function takes the core lock, checks the binding, original stock, claim, time window and empty membership and access history. It inserts one owner, records consumption and clears the pending flag atomically. Failure rolls back all three changes. The operator can review the timestamps without exporting attempt IDs. Protect this audit as account data.

Use the [binding and recovery instructions](platform.md#update-and-recovery) for the first upgrade. Preserve the original UUID and grant policy when restoring a backup. A copied database can retain all these values. Check the intended provider branch separately and keep the copy isolated.

## Platform configuration

The platform owns the [configuration migration](../starter/scripts/migrations/001_business_settings.sql) in the dedicated `culina_config` schema. The [operator](../starter/scripts/configuration.ts) uses `migrateApplication`, transaction advisory lock `(1129663561, 28)` and a separate `schema_migrations` ledger. Append numbered SQL files and their normalized SHA-256 checksums to the [reader manifest](../starter/lib/configuration.ts). Preserve all earlier entries. Core and operations ledgers and structure comparisons stay independent.

| Relation | Invariant |
| --- | --- |
| `business_settings` | One current revision pointer. A missing pointer blocks startup. |
| `configuration_audit` | Immutable to the runtime after insertion. Revision 1 records the PostgreSQL importer. Later revisions record the verified GitHub subject. Each entry has a timestamp, event and full versioned JSONB profile. |
| `module_activation` | One enabled or disabled row per supported module. All must reference the current revision and agree with the profile. Storage and historical data remain in place. |

Deferred foreign keys let the writer advance the pointer, update activation and append the snapshot in one transaction. A read checks the ledger and latest revision in one statement. No migration runs at build time or in the request path. Runtime grants allow reading the ledger and current state, updating only the pointer and activation columns, and inserting audit revision, actor, snapshot and onboarding checkpoint. Protect the login and restrict access to snapshots and backups, which can contain historical contact details.

Activation reads check the full row count and every revision before comparing flags against the saved screen IDs. Disabling a screen retains its row, settings, tables, permissions and historical references. Re-enabling follows the same owner check and revision protocol. Existing application permissions and publication rules still apply.

For a previously adopted installation, verify the original core and module history through its trusted adapter first. In an operator transaction call `migrateConfiguration(tx, { kind: "upgrade", importSettings: true })` once with the reviewed legacy preferences. Use `importSettings: false` on subsequent upgrades. Apply the restricted configuration grants shown in `installStorage` through the original grant manager. Verify startup with the runtime role. Never rerun fresh provisioning to convert adoption lineage. Follow the [platform recovery procedure](platform.md#update-and-recovery).

## Database integrity and identifiers

- Primary stock location: a singleton designation references an active location. Migration 001 attaches location checks to balances, counts, orders and movements; other historical locations remain readable.
- Recipe references: the database assigns a category letter followed by 00–99. Archived references stay reserved within their category. The internal recipe ID and revision are separate. Migration 001 uses advisory lock 1129663561 with subkey 112; keep the default recipe lock for the neutral baseline.
- Relationships: foreign keys protect linked inventory, supplier, purchasing and count records. Receipt reversals are retained as events; the `active_purchase_receipts` view excludes reversed receipts.
- Quantities: migration 002 rejects non-finite and invalid negative stock, preserves nullable unknown balances and allows negative movement deltas. Barcode and manual count quantities reject excess significant decimal scale instead of silently rounding. Existing invalid rows cause the migration to fail.
- Operation identifiers: the movement operation index supports lookup but is not unique. The library serializes cooperating writers with advisory locks and validates exact retries. Direct SQL writers do not inherit that protection.

The public core excludes listings, prices and production records. Their adapters require a separate operations schema. See [security](../SECURITY.md) for the isolation model and [transaction behavior](transaction-hardening.md) for concurrent writes.

## Upgrading counts to migration 003

Pause stock writes and run `initialize` in the original fresh or adoption mode before starting the matching kitchen package. The migration takes a table lock and assigns each existing balance a UUID. It preserves quantities, timestamps, prior checksums and count history. Older open counts have no reliable starting revisions. Review and cancel them, then start new counts. Keep older workers offline because they still use timestamps. For rollback, restore a verified pre-upgrade backup with matching packages or use a reviewed forward migration.

An insert trigger records the visible balance revisions for the session's location. The runtime account needs permission to read balances when opening a count. Every balance update gets a new revision, even if the quantity stays the same. Completion locks the counted rows in ingredient order and rejects the entire count if a revision changed or was missing at opening. Uncounted balances can change during a physical spot count. Completing or cancelling a session clears its revision snapshot and keeps the audit records.

## Managed module deployment

Use the [database installation guide](../packages/db/README.md#managed-module-storage) for setup order. The optional installer uses the core transaction advisory lock. The operations schema has an independent culina_modules ledger keyed by module and integer version. Checksums cover each SQL file with normalized LF endings. Preserve released files and append versions. Neither enabling storage dependencies nor disabling a screen changes authorization or deletes data.

- Catalog rows use UUIDs, JSON drafts, an owner reference and a revision beginning at one. Saving clears visibility and approval. Approval must be present exactly when visible.
- Price records reference a core ingredient and recorder. Quantities must be positive with at most six decimal places. Dollar totals allow zero and at most two decimal places. An identity sequence resolves same-day ordering.
- Production plans reference market and product listings and retain frozen estimates. Packing records the actual yield. Closing records the result. Cancellation retains the original plan. The database checks state and audit field consistency. The production adapter enforces allowed transitions.

The [startup probes](../packages/db/src/installation.ts) verify the ledger, column access and PostgreSQL types of required stores, including hidden dependencies. A false join returns type information even for empty tables. These reads leave data untouched. Full structure and grant checks remain operator responsibilities. The [platform diagnostic](platform.md#check-installation-readiness) also checks effective column access on the platform tables, sequence privileges, access to the owner procedure and role restrictions inside a read-only snapshot. Review its [runtime expectations](../starter/lib/runtime-access.ts) alongside changes to operator grants.

On re-entry the operator verifies history and replays the installed module set in a disposable comparison schema. Unknown histories, checksum mismatches or structural drift abort the entire optional upgrade. The operator needs database CREATE and access to core references. Module grants are deployment-specific and excluded from this structural comparison. Core verification continues to compare ACLs. Keep core grants consistent with the baseline and rehearse permission changes on a disposable copy.

Use separate runtime and operator accounts. The startup reader needs schema USAGE, SELECT on the core ledger, locations and culina_stock_location, and SELECT on the operations ledger and required tables. Grant runtime domain permissions separately. Restrict schema creation and ledger writes to the operator. Do not grant untrusted roles CREATE in the search path. Pass the same validated schema to listingStore, priceBook and production.

Existing custom layouts stay under their original migration owner. To switch, create a new managed schema, rehearse an explicit mapping of IDs, revisions, evidence and historical snapshots, and verify counts and permissions before redirecting adapters. The installer never imports legacy application rows. On failure, keep traffic on the previous configuration. For a committed additive change, roll back package versions and routes together and preserve the new tables. Restore a verified backup or use a reviewed forward migration for incompatible data changes.

## Optional fresh runtime-role policy

Fresh starter installations can call `initialize(db, { kind: "fresh", runtimeRole: "food_runtime" })` with a pre-created separate restricted login role. The operator's transaction grants the limited core API access and applies identical grants when replaying the core in its scratch schema; unexpected additional table/column ACLs still fail structural comparison. The default initializer remains unchanged. PostgreSQL row-lock statements require UPDATE on at least one column of the locked table, so the opt-in policy grants UPDATE only on `manager_accounts.created_at` and `culina_stock_location.singleton` for those tables; it cannot change identity, status, role or primary location. The operator must ensure dedicated database privileges, restricted role memberships and schema ownership; the host's operator separately grants optional module access. Use the same runtime role on upgrade. Legacy adoption is not changed. See [starter setup](../starter/README.md).

## Owner access upgrade

The operator applies [configuration migration 002](../starter/scripts/migrations/002_access.sql) on fresh setup or a normal `npm --prefix starter run db:upgrade` from 001. Back up first and drain older readers. Never repeat a legacy import. The core ACLs and prior migration bytes stay unchanged. Custom adopted installations must mirror the [platform grants](../starter/scripts/configuration.ts) after their own core checks.

Only the operator owns the fixed-search-path function. The runtime gets EXECUTE and revision-only audit reads. It still cannot directly change roles or status. The function trusts the server to supply a verified actor, locks the installation's access changes, checks current ownership, expected roster revision and the remaining active owners, then writes the prior and new values together. Keep database credentials private. Direct operator writes bypass this contract.

A failed upgrade rolls back with the operator transaction. After commit the older reader rejects the new ledger. Stop traffic, preserve the current database and reconcile subsequent writes and revocations before restoring the paired pre-upgrade backup and matching code on an isolated target. Verify owners, permissions, revisions, approvals and operational history before resuming. Never delete ledger rows to downgrade.

## Public brand images

[Configuration migration 003](../starter/scripts/migrations/003_public_brand_assets.sql) adds a dedicated table for the current logo and homepage image. Each installation uses its own database. The restricted runtime has SELECT, INSERT and DELETE on this table. The existing version 1 settings gain optional branding metadata. Configuration snapshots retain IDs and descriptions, without original files or prior image bytes. Back up the configuration schema and image table together.

On fresh setup use the standard initializer. From 002, back up, drain older instances and run `npm --prefix starter run db:upgrade` with operator credentials. No settings reimport or startup writes. Custom installations must mirror the [runtime grants](../starter/scripts/configuration.ts). Reads check both references against current slot IDs. The same owner lock, revision check and transaction cover image replacement, activation and audit. A failed edit or interrupted upgrade rolls back.

To undo a publication, upload the previous original or remove the image. For a framework rollback, preserve the current database, reconcile subsequent writes and access changes, then restore the matching pre-upgrade backup and binary on a separate target. Earlier readers reject the new ledger. Never edit migration history. Verify the [public pages](public-themes.md#owner-branding) and access policy before switching traffic.

## Guided setup progress

[Configuration migration 004](../starter/scripts/migrations/004_onboarding.sql) adds a nullable `onboarding_step` column to the configuration audit. Existing snapshots and choices remain unchanged. A null value means the owner can start by reviewing business details. Each guided save records the next step (`theme`, `modules` or `complete`) on the new revision. Ordinary settings edits retain that value. The portable version 1 settings object has no installation progress or operator fields.

The [owner form](../starter/lib/owner.ts) binds the current step, account, installation, origin and revision. The server derives the next step from the current row. The [writer](../starter/lib/configuration.ts) locks active ownership, checks the expected revision and step, then commits the settings, activation and progress together. Concurrent submissions cannot advance twice. The runtime can select and insert the new column but cannot edit historical progress.

Back up, drain older hosts and run `npm --prefix starter run db:upgrade` before starting this revision. Repeat the read-only readiness check with runtime credentials. The older reader rejects a longer configuration history. For rollback preserve the audit, reconcile later writes and use a compatible forward repair or restore a matching host and verified backup in isolation. Never remove a ledger entry to restart setup.
