# Culina 0.2.0 release preparation

Status: preparation for 0.2.0 and its first candidate, 0.2.0-rc.1. Registry publication and promotion to main require separate approval.

## Changes since 0.1.0

- Configurable administration shell, route policies, module navigation and authorized server commands.
- Explicit recipe yield, unit and serving/batch configuration in the generalized planner.
- Optional catalog, costing and production storage with operator-only initialization and read-only startup checks.
- Account row locks on guarded writes, archived photo protection and minimized public and client payloads.
- Local reference dashboard exercising full and reduced module configurations with disposable data.

## Compatibility review

Compared the public package export maps against the reviewed main baseline (commit c7e701583f979f20ac2d2061da9d702a4fb240a1e0e2a725c6dae312ddf41daa). All prior public subpaths remain present. The staged package set uses synchronized exact internal peer versions. This is a minor-version release of a pre-1.0 library with intentional behavior changes.

| Package | Review and migration guidance |
| --- | --- |
| core, auth | Existing public entries retained. |
| admin | Existing settings and guards retained. New dashboard config and fresh scope checks are opt-in. |
| db | Adds /installation. Core baseline and migrations 001 and 002 have identical source hashes to 0.1.0. Run [migration 003](database.md#upgrading-counts-to-migration-003) for balance revisions before restarting kitchen workers. Optional storage needs explicit initialization. |
| kitchen | Cancel and restart counts opened before migration 003. Owner mutations use stronger locking. Archived card photos are unavailable. Review runtime grants. |
| catalog | Market projections validate public fields. Invalid drafts are omitted, and publication still requires current review. |
| costing | Supply explicit yields and ounce dimensions; review line scaling, density and incomplete demand. See [planning configuration](../packages/costing/README.md#planning-configuration). |
| ui | Adds /modules and /workflows. Existing binders remain available. Dashboard module hosts need the matching admin, catalog, costing and React DOM peers. Check layout in the integrating host. |

Existing code that relied on inferred yields, recipe identifiers or ambiguous ounces must be corrected before using forecast results. Dashboard writes require matching active GitHub owner and read/write access. See [security](../SECURITY.md) for host authorization and cache responsibilities. PostgreSQL locking reads may require appropriate UPDATE privilege on at least one account column in addition to SELECT. Review grants with a restricted runtime role; never use migration credentials for normal application operations.

## Database upgrade

1. Save the previous exact dependency set, lockfile, migration history and a verified database backup.
2. Rehearse in a disposable copy. Use the correct original core initialization mode and verify core ledger and location; do not reprovision existing owners. Do not rewrite the historical SQL or ledger.
3. Choose a trusted, unused operations schema (or an already managed compatible module schema) and initialize only required modules through the migrations entry point. Existing application-owned schemas need a separately reviewed migration adapter; no automatic adoption of unrelated tables is provided.
4. Validate startup with the runtime account using checkInstallation. Verify inventory, recipes, supplier orders, prices and public records before enabling dashboard routes.
5. Upgrade the eight packages or required peer subset together. Verify lockfile integrity against the reviewed release manifest. Run the application's separate integration tests before any real deployment.

The staged integration test reconstructs the 0.1.0 database from checksum-pinned historical SQL, seeds synthetic account and balance records plus an independent legacy schema, and uses the target package's migrations and startup checks. It verifies existing data and core ledger are preserved, optional schemas install and repeat initialization is a no-op. It does not rehearse a particular business database or migration of legacy application-owned tables.

## Release acceptance

- Verify PR to dev, then a separate promotion PR to main.
- Run full npm check including the two standalone profiles and Chromium at desktop, tablet and mobile widths.
- Run independent PostgreSQL 17 race checks.
- Stage candidate and stable versions into separate empty directories. Review eight archive manifests and SHA-512 digests; install exact staged archives and run the staged upgrade and reference tests.
- Review compatibility and rollback notes. Verify registry version availability only with authorized registry access before publication.
- PRs and pushes never publish; an authorized manual dispatch is required. See [release procedure](releases.md).

No live databases, downstream applications or real accounts are required by these checks. Physical devices, real login and deployment behavior remain the integrating application's responsibility.

## Rollback

Stop stock writers before rollback. The 0.1.0 installer expects the original core ledger through 002. Restore a compatible database and matching package set together or use a reviewed forward migration. Disable module routes before rollback. The new optional schema can contain legitimate data after use, so never automatically drop it. If database changes cannot be reconciled, restore a verified backup following a reviewed recovery procedure; preserve new operational records as appropriate. Package rollback alone cannot undo migrations or data changes. Never overwrite published package versions; fix a collision by preparing a new version.
