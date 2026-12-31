# Database operations

A clean checkout builds a local, synthetic [PGlite snapshot](../scripts/example.ts). The example is read-only and does not require PostgreSQL credentials. A configured connection always selects the business database. It never receives sample rows.

## Fresh installation

Use the [Neon setup guide](vercel-neon.md) for the shortest path. Keep each business in its own database. Setup creates separate application and migration logins and binds the runtime login, database and installation UUID. The web login cannot install schemas or assign an initial owner.

For a self-managed PostgreSQL service with pre-provisioned roles, use an isolated operator shell. Supply a restricted `DATABASE_URL`, a separate `MIGRATION_DATABASE_URL` for the same database, a new version 4 UUID as `CULINA_INSTALLATION_ID`, the verified `OWNER_NEON_ID` user UUID and the branch `NEON_AUTH_BASE_URL`. Use direct connections with verified TLS for remote databases. Follow the [role checks](../scripts/initialize.ts) and [runtime grant checks](../lib/runtime-access.ts). Run `npm run db:setup` on a dedicated empty target. Keep credentials in a secret manager and out of command history.

Add `application_name=culina-<installation UUID>` as a query parameter on the runtime URL or supply the same `CULINA_INSTALLATION_ID` separately. Use a unique random `NEON_AUTH_COOKIE_SECRET` of at least 32 characters. Leave operator variables out of the app. For a read-only preflight, use `npm run db:check` in a new shell with only runtime settings. The CLI reads process environment variables. Verify actual sign-in separately.

## History and upgrades

Core kitchen data, operational modules, business configuration and installation binding have independent ledgers. Preserve the [original lineage](decisions/002-database-lineage.md), checksums, audit revisions and historical identities. Append migrations and regenerate embedded SQL with `npm run generate`. A missing ledger or checksum mismatch requires investigation.

1. Pause writes and rehearse on an isolated backup. Check the original UUID, database, roles, version and active owner. Finish any pending legacy setup with the matching earlier revision. The operator command requires an existing bound installation with saved settings.
2. Enable Neon Auth and verify each user's identity on that branch. Keep the original actor ID in the legacy `manager_accounts.github_id` column. The [new mapping](../scripts/migrations/005_neon_accounts.sql) pairs this key with a Neon issuer and UUID. Historical IDs alone grant no access.
3. Use the operator variables above with the original installation UUID. Set `EXISTING_ACTOR_ID` to the verified active owner's numeric account key and `OWNER_NEON_ID` to their Neon user UUID. Run `npm run db:upgrade`. Repeat with independently verified pairs for existing active staff. No binding is inferred from an email address. Conflicting pairs are rejected.
4. Switch to the matching application and runtime settings. Rotate the cookie secret. Run the preflight and check owner sign-in, staff roles, public approvals, stock location and audit attribution before enabling traffic. Do not carry over old OAuth secrets or sessions.

If a new setup stops, retry the same profile and inputs. Preserve the installation record. Do not reset tables, edit checksums or bootstrap replacement settings. For rollback, pause traffic, preserve changes since backup, rehearse a matching application and database restore in isolation, reconcile edits and withdrawals and verify access again. Prefer repairing forward when a downgrade would discard data.

## Public brand images

Configuration migration 003 stores the current re-encoded logo and homepage image separately from the settings revision. Back up the assets and configuration together. A revision records the ID and presentation metadata. It cannot recover replaced image bytes. Check public URLs after a restore and keep private recipe photos behind the dashboard authorization checks.
