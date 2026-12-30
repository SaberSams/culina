# Run the Culina platform from source

Use a checkout containing the platform changes, Node 22.14+ on the 22 line or Node 24+, npm and a Git client compatible with this SHA-256 repository. The Next.js project directory is `starter`. Keep the whole checkout. The separate [demo](../apps/demo/README.md) is the quickest way to try synthetic workflows without an account or database.

## Build

From the repository root, with no business or operator credentials set, run:

```sh
npm ci --ignore-scripts
npm run platform:build
```

This builds shared code before the Next.js Webpack build. The platform consumes the root lock and internal workspaces. There is no export, private npm token, application fork or migration step. A build alone does not establish database readiness.

## Configure an installation

For Vercel and Neon, choose [managed installation](managed-installation.md) through a protected GitHub environment or [linked database setup](vercel-neon.md#use-the-linked-neon-database) on a trusted computer. Both use the same operator checkpoints and restricted runtime. The following procedure is for manual installations.

1. Use a separate empty PostgreSQL database with an operator login and a different restricted runtime login. See the [database setup and role example](../starter/README.md#database-and-authentication). For remote connections require certificate verification with `sslmode=verify-full`. Confirm both logins target the intended database and branch. A matching database name alone is insufficient.
2. Copy [the example](../starter/.env.example) to `starter/.env.local` for local development only. Generate a UUID once with `node -p "require('node:crypto').randomUUID()"`. Save it as `CULINA_INSTALLATION_ID` in the protected runtime settings and use the same value in the operator shell. Keep it with your backup inventory. Use `APP_ORIGIN=http://localhost:3000` locally. Set your own identity, description, color, time zone, category and stock settings. Example branding is fictional. Keep the primary stock ID aligned with the installation. The platform validates these [portable settings](business-configuration.md#portable-installation-settings) independently of the deployment credentials.
3. Register an independent GitHub OAuth app for each origin. For local use register `http://localhost:3000/auth/callback`. Set the client ID, client secret, independent 32-byte random hex session key and restricted `DATABASE_URL`. Keep the file untracked. Never put operator settings, access tokens or database credentials in client variables.
4. In a trusted operator shell supply `MIGRATION_DATABASE_URL` and the intended owner's independently verified numeric `OWNER_GITHUB_ID`. Run `npm --prefix starter run db:init` from the repository root. This pins the account and installation, reserves stock and imports the reviewed business preferences as revision 1. The final storage checkpoint is `ready`, but the startup check reports `claim`. No membership exists yet. Retain the original inputs for recovery.
5. In a separate runtime-only shell start the built application with `npm --prefix starter run start:claim`. For local development use `npm run platform:dev`. Keep the canonical origin accessible only to the setup participants. On a host that starts Next.js directly, protect the canonical site and confirm `claim` with the startup check before continuing.
6. In the original operator shell run `npm --prefix starter run db:authorize-owner`, then close the shell. Have the intended owner visit `/admin/sign-in`, choose **Sign in with GitHub** and finish within 15 minutes of authorization and 10 minutes of starting sign-in. Only the pinned numeric account can complete this step. No claim value needs to be copied or sent to the browser.
7. Stop the temporary start process. In the application shell run `npm --prefix starter run check:startup` and confirm `ready` before normal startup with `npm run platform:start`. Check `/admin`, inventory and recipes and confirm only approved content appears at `/menu` and `/schedule`. Rebuild after shared code changes.

The Next.js configuration rejects nonempty migration URL, owner ID and seed controls. Existing local installations must move these out of automatically loaded environment files and restart. Explicitly set business name and description if relying on the earlier sample defaults. This build uses neutral fallback text. Do not run sample seeding for a business.

## Check installation readiness

Run `npm --prefix starter run check:startup` after building the workspaces. Use the same runtime settings and login as the candidate. Keep the command and its output in a trusted shell. It opens one read-only, repeatable-read transaction and never runs operator SQL. Normal source and standalone start commands require `ready`. The temporary `start:claim` command requires `claim` and is only for protected first sign-in. Builds stay offline. On hosts that invoke Next.js directly, run the check separately before routing traffic. No visitor endpoint reports these states.

| State | Next step |
| --- | --- |
| `deployment` | Check Production metadata and remove operator variables, seed flags and hosted development overrides. Previews and custom environments are rejected before connecting. |
| `configuration` | Verify the canonical origin, client settings, session key and connection URL. Use each supported URL option at most once. The options are `sslmode`, `channel_binding`, `application_name` and `connect_timeout`. |
| `unavailable` | Check the endpoint, network, TLS and service health. Retry with the same runtime settings. |
| `target` | Verify the actual database, session login and primary location recorded during the first import. Check the provider branch independently. |
| `permissions` | Review the login and its effective grants with the operator. Check ownership, memberships, CREATE privileges and missing or excessive access. Keep privileged credentials out of the runtime. |
| `empty` | No application relations were found. Confirm a dedicated, unused target and initial owner before following the setup procedure. |
| `partial` | Check which ledgers exist and which known steps committed. Verify the backup and determine whether a legacy import or upgrade is needed. |
| `drifted` | Compare recorded checksums, activation, stock binding, audit revisions and stored settings to a verified copy. Preserve the original records. |
| `incompatible` | Check for an unrelated database, newer history or unsupported storage or settings. Use a compatible revision or rehearse a forward repair. |
| `claim` | Storage passed verification. Complete the [first owner sign-in](#configure-an-installation) on the protected site. |
| `owner` | Verify active owner access out of band. Keep setup and account recovery under operator control. |
| `ready` | Exit code 0. Test sign-in, access rules and public content before admitting traffic. All other states exit 1. |

The check compares the actual database and login with the trusted URL. It also checks the original location against the latest saved profile and active stock record. A clone can share these values. Confirm the intended provider project, endpoint and branch independently. For bound installations, both startup and application storage require the matching UUID and a completed setup record. An exact clone can carry the same UUID. Keep restored copies isolated.

All three physical stores must remain intact, including those hidden from navigation. The diagnostic inspects runtime grants without issuing writes. It cannot prove the provider accepts writes, verify OAuth with GitHub, or replace the operator's full schema comparison. A failed check leaves installation state unchanged. Keep the prior compatible revision serving while investigating.

## Vercel

Follow the [Vercel and Neon rehearsal](vercel-neon.md) to choose a Git connection or independent copy, provision roles, run the offline provider check, isolate previews and clean up a disposable installation. The manual local path needs no paid hosting.

Import the same reviewed repository for each independently managed installation. Choose Next.js, Root Directory **starter** and enable **Include source files outside of the Root Directory**. Use the checked-in [commands](../starter/vercel.json), default output and Node 24. Keep system variables enabled. The install command changes to the repository root. The build validates production metadata before building from that root. The exported standalone app retains its own configuration.

Use a dedicated project, domain, database, OAuth client, session key and owner set for each installation. Scope runtime values including `CULINA_INSTALLATION_ID` to Production. Set `APP_ORIGIN` to the canonical HTTPS origin without a trailing slash or use the Vercel production domain. Register that origin plus `/auth/callback`. Do not use deployment aliases for OAuth. The persistent build rejects previews and custom environments. Disable those builds for this project or use the sandbox in a separate project with no business credentials.

Keep operator and seed settings off Vercel, including unused integration credentials. Use the restricted role only. With Neon, verify the selected branch, role, TLS and connection options. Prefer a direct session for the external operator. A direct URL is not by itself a separate role. Test the chosen runtime connection with transaction, search path and concurrency checks. No deployment-time DDL runs.

## Resume setup

Use a dedicated operator login with database and public schema CREATE, public schema USAGE and ownership of the objects it manages. Both logins must be independent, without role memberships, superuser, database creation, role creation, replication or row security bypass. Use the restricted runtime login for all web traffic. Both URLs accept the same connection options as the startup check. The operator checks both live sessions with a transaction-scoped advisory lock, so a pool and a direct endpoint can differ in name. Verify the intended provider target and backup independently.

Keep traffic paused until setup and `check:startup` both pass. A fresh `db:init` commits each [checkpoint](database.md#operator-checkpoints) with its effects. If interrupted, run the **same command** with the same UUID, roles, owner and reviewed settings. The database determines the resume point even if the process stopped before printing it.

| Last committed checkpoint | What the next run does |
| --- | --- |
| None | Verify an empty target and install the core. A rejected preflight leaves no setup record. |
| `core` | Match the pinned owner and settings, provision the primary location and import revision 1. |
| `configured` | Use saved settings to install all stores and apply runtime grants. |
| `installed` | Verify the installation through the actual runtime login. Repair missing grants as the operator before retrying. |
| `ready` | An initialization retry checks the pending state or the original active owner. It cannot issue a claim, add membership or reactivate anyone. |

## First owner recovery

Keep traffic paused. If a sign-in times out, check readiness first. For `claim`, verify the target and original GitHub ID out of band. Repeat `db:authorize-owner` with the same inputs and start a **new** sign-in. This revokes earlier attempts. Rerunning `db:init` never extends an authorization. If the callback disconnected after commit and readiness is `ready`, sign in normally. A completed claim cannot be replayed.

For `owner`, a mismatched account, an incorrect pinned ID or a conflicting access history, stop and involve the trusted operator. Preserve the [claim history](database.md#operator-checkpoints) and verify backups. Do not reset the record, change the installation ID, delete membership or use setup to recover a suspended account. Never run an older host against a pending installation.

## Update and recovery

Pin the prior deployment and environment. Back up and rehearse on a disposable copy. Hold domain assignment and protect staged deployments. Use the same database branch and restricted role as the current installation. Keep the direct operator credential in a separate shell. Stop older workers and pause writes during the transition. For a platform predating the setup record, generate and retain a UUID as above. First binding requires explicit `--bind-installation` after verifying the target. This flag cannot replace an existing binding. An unbound installation can continue running without the new variable until this upgrade.

| Starting state | Operator action at the repository root |
| --- | --- |
| Empty dedicated database | Follow [initial setup and sign-in](#configure-an-installation). |
| Existing platform using environment preferences | Verify the backup, original business variables, recipe category and stock ID. Run `npm --prefix starter run db:upgrade -- --bind-installation --import-settings`. The operator's PostgreSQL identity is recorded for the import. This command never provisions an owner. |
| Already configured, no setup record | Run `npm --prefix starter run db:upgrade -- --bind-installation`. Keep the saved settings and owners. |
| Already bound platform | Run `npm --prefix starter run db:upgrade` before starting this host. This appends setup migration 002 and preserves existing memberships. Bound sessions need fresh sign-in. No legacy variables are needed. Repeating an explicit import preserves the saved values and history. |
| Adopted core | Retain the original [adoption procedure and grants](database.md#platform-configuration). The platform CLI expects fresh lineage. |

For upgrades, changes to configuration, core, stores, grants and the `installed` checkpoint commit together. The runtime verification follows in a separate transaction. An interruption before commit rolls back the upgrade. A failure after commit leaves the checkpoint available for verification. If interrupted, check the target and migration state before retrying the same command. A plain upgrade without settings fails. A missing profile on a recorded migration, inconsistent activation or an unsupported version requires investigation. Keep traffic off the candidate. Never drop the configuration schema or reset the ledger to force a new import.

After closing the operator shell, run `npm --prefix starter run check:startup` with only runtime credentials. Verify sign-in, sign-out, denied access, public projections and saved business data before allowing traffic. Remove legacy preferences from hosted runtime settings after migration. The build still validates any supplied legacy values without contacting PostgreSQL.

An exact migration history mismatch blocks startup. If the previous binary cannot read the upgraded schema, drain older processes and pause writes before the change. Restore matching code and data to an isolated target or apply a reviewed forward repair. Reconcile intervening writes before switching traffic. A domain rollback does not roll back PostgreSQL. Preserve the configuration schema and audit snapshots. The environment-only reader ignores saved edits and module choices. Use it only after verifying matching original settings and compatible access policy. Otherwise keep traffic paused for a forward repair or verified restore.

After the first owner signs in, use the guided setup in the dashboard. Promotion remains under operator control. Confirm provider Git import, actual permissions, TLS, callbacks and health with disposable resources before any live rollout.
