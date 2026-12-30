# Food-business starter

This directory hosts the persistent Next.js application. When working in the full Culina repository, follow the platform guide in docs/platform.md at the repository root. The export instructions below apply to independent copies. The public menu and schedule contain only approved projections, and the administration uses Culina's existing routes and guards. Business settings and PostgreSQL credentials belong to this host, not to Culina.

## From Culina checkout to independent project

The ninth dashboard package is private and **not yet released**. From Culina, run `npm ci --ignore-scripts`, `npm run build`, then `npm run starter:export -- ../my-food-business`. The destination must be a new directory outside the workspace. The exporter packs all nine packages with exact versioned filenames, copies only the starter sources, and copies the independent checked-in lockfile, refreshing local archive entries if needed. In that new directory run `npm ci --ignore-scripts` (commit package.json, package-lock.json and the nine archives to your **private** new repository). Do not commit the parent monorepo or symlink its node_modules. The export includes the Apache 2.0 license for Culina and the starter. Keep credentials and business data out of version control. Node 22.14+ (22 LTS or 24+) is required.

## Read the startup result

Run `npm run check:startup` from this directory with only the runtime settings. The command prints one state and a suggested action. Keep the output in a trusted shell. Only `ready` exits 0. Every other state exits 1 and stops `npm start`. Run the check separately before switching traffic if your host starts Next.js directly.

- For `deployment` or `configuration`, check Production metadata, origin, OAuth, session key and runtime URL. The URL accepts one each of `sslmode`, `channel_binding`, `application_name` and `connect_timeout`.
- For `unavailable`, `target` or `permissions`, confirm connectivity, database, login, provider branch, original stock binding and effective runtime grants. A cloned database may have identical names and records.
- For `empty` or `partial`, verify the intended target, backup and setup history before the operator chooses an initial install, upgrade or recovery.
- For `drifted` or `incompatible`, hold traffic and reconcile the saved profile, activation, migration records and all installed stores against a compatible revision. Preserve audit history.
- For `claim`, keep traffic paused and complete first sign-in using the steps below.
- For `owner`, verify active owner access with the trusted operator.

The check uses one read-only snapshot and does not change the installation. Verify actual sign-in, public pages and authorized writes separately before rollout.

## Linked Neon setup

After installing dependencies, run `npm run setup:neon` locally in the export root. Use an empty dedicated database in your existing project. Paste the administrator connection URL at the hidden prompt, enter the verified numeric GitHub ID and confirm the target. The command generates restricted logins and runs initialization. It accepts standard Neon password connections. The local PostgreSQL password prompts below apply only to local PostgreSQL.

Back up `~/.culina-default/` privately. Keep `operator.env` offline. For an integration that supports role selection, select the generated runtime login and copy only the UUID and session key from `vercel.env` into Production. Keep the matching pooled and direct URLs. A connection name such as `FOOD` needs `CULINA_NEON_PREFIX=FOOD`. For a Marketplace connection locked to the database owner, stop injecting its credentials into this web project, retain the database and import all three settings from `vercel.env`. Add the OAuth settings below and redeploy.

Before first sign-in, confirm startup reports `claim`. Run `npm run setup:neon -- --authorize-owner` locally and complete the GitHub sign-in procedure below. If interrupted, reuse the same setup command, profile, ID and database. Use `npm run setup:neon -- kitchen2` and `npm run setup:neon -- --authorize-owner kitchen2` for a separate installation. The following manual method remains available.

## Database and authentication

1. Create a dedicated empty PostgreSQL database per installation, with separate schema-owner/migration and runtime login roles. Local loopback PostgreSQL is supported. For remote databases, specify `sslmode=verify-full` and use certificate validation. Set `DATABASE_URL` to runtime. Supply `MIGRATION_DATABASE_URL` only in a separate operator shell and verify both connect to the same installation (the host may differ for pooled vs direct connections). Never use the operator credential in the production web app.
2. Copy .env.example to .env.local and fill runtime values only. Generate a UUID once with `node -p "require('node:crypto').randomUUID()"`. Save it as `CULINA_INSTALLATION_ID` with the runtime settings and retain the same value for operator retries and recovery. Customize business name, description, accent, time zone, stock location and recipe category. Generate an independent 32-byte hex SESSION_KEY for each installation. Register a GitHub OAuth App for the exact canonical origin with callback `APP_ORIGIN/auth/callback` (create separate OAuth Apps for local and production); set client ID/secret, and in the separate operator shell set OWNER_GITHUB_ID to your **numeric** GitHub user ID (not login or email). No demo auth bypass is available. The operator selects the intended owner before sign-in.
3. In the operator shell run `npm run db:init` with both connection URLs, installation ID, intended owner ID and reviewed preferences. Each commit records progress. The stages are `core`, `configured` (primary location and revision 1), `installed` (stores and grants) and `ready` (storage verified). Resume with the same command and inputs. The owner account still needs verification.
4. In a separate runtime shell without operator or seed settings, confirm `npm run check:startup` reports `claim` and exits 1. Keep public traffic paused. Run `npm run start:claim` after building, or `npm run dev` locally. For hosted setup protect the canonical site and start the candidate there.
5. In the operator shell run `npm run db:authorize-owner` with the same inputs, then close that shell. Have the intended owner open `/admin/sign-in` and use **Sign in with GitHub**. Complete sign-in within 15 minutes of authorization and 10 minutes of starting sign-in. There is no setup code to share. Stop the temporary server after successful sign-in. Confirm `npm run check:startup` reports `ready` before normal startup.
6. Optional: on a new **disposable** installation only, supply the verified owner ID and `ALLOW_SYNTHETIC_SEED=yes` only in a separate operator shell and run `npm run db:sample`. It creates sample ingredient, stock, recipe, cost and published product/market through the catalog API; set SAMPLE_* variables to customize. This is not an idempotent production import. If it fails partway, discard/recreate the disposable database. Do not seed a real customer database.

If sign-in stalls, check readiness. For `claim`, verify the original GitHub ID and target, rerun `npm run db:authorize-owner` and begin a new sign-in. The previous attempt becomes invalid. For `ready`, sign in normally. The operator can review issue, replacement and completion times in `culina_setup.owner_claims`. Preserve that history. Setup cannot change the pinned ID or restore a suspended account. Never run an older host while a claim is pending.

To cost a first recipe without sample data, add its ingredients in Inventory. In Costing,
record each purchase with its date, quantity, unit, total paid in USD and source. Link the
ingredients in Recipes, then calculate the recipe cost as of a date covering the purchases.

For a disposable local PostgreSQL instance, connect as the local database administrator (for example `psql -U postgres -d postgres`) and run the following once. The interactive password prompts prevent credentials from being stored in this guide or SQL history.

```sql
CREATE ROLE food_migrator LOGIN;
\password food_migrator
CREATE ROLE food_runtime LOGIN;
\password food_runtime
CREATE DATABASE food_starter OWNER food_migrator;
REVOKE CONNECT ON DATABASE food_starter FROM PUBLIC;
GRANT CONNECT ON DATABASE food_starter TO food_runtime;
```

In .env.local set `DATABASE_URL=postgresql://food_runtime:<encoded-password>@127.0.0.1:5432/food_starter`. In the operator shell only, set `MIGRATION_DATABASE_URL=postgresql://food_migrator:<encoded-password>@127.0.0.1:5432/food_starter`; replace placeholders and URL-encode special characters. Use your own local port. To find the numeric GitHub ID, open `https://api.github.com/users/YOUR_GITHUB_LOGIN` and use the verified account's numeric `id`. Use separate OAuth App registrations and randomly generated session keys for each site. On hosted PostgreSQL, provision equivalent independent roles through the provider and verify server certificates; role ownership policies vary.

Use a dedicated operator with database and public schema CREATE, public schema USAGE and ownership of managed objects. Both roles must be separate logins without role memberships, superuser, role or database creation, replication or row security bypass. The command verifies that both connections reach the same database using a transaction-scoped advisory lock. Independently confirm the provider branch before binding or restoring a copy.

The starter's explicit migration command uses the database package's opt-in fresh-installation runtime role policy. The runtime role must already exist as a restricted login role, must not own the database or be a member of any other role, and must not have CREATE privileges. Use a simple PostgreSQL role identifier (letters, digits, underscore or hyphen). The policy grants SELECT on core relations and ledgers, only the operational write privileges required by the core API, and minimal column UPDATE on `manager_accounts.created_at` and `culina_stock_location.singleton` for PostgreSQL row locks. It does not grant permission to change membership identity/status/role, primary location, ledgers, or delete audit records. The application does not write the two lock columns. The database still trusts its runtime credentials; keep them server-only, dedicated and limited, and review role membership and inherited grants. The migration runner applies the expected policy to both installed and replayed core schema ACLs so an upgrade can verify drift without suppressing ACL checks. It separately grants only the optional module operations required by the starter. On an incompatible existing installation stop and consult the database guide; this starter is for fresh dedicated installations, not legacy adoption.

## Persistent settings and upgrades

For a previously bound installation, back up and run `npm run db:upgrade` before starting this build. Setup migration 002 preserves existing membership. Bound users must sign in again.

For the first upgrade of an installation without a setup record, generate a UUID as above. Keep the original installation offline during binding and verify a restorable backup. If settings are already saved, use `npm run db:upgrade -- --bind-installation`. Unbound databases can keep running without the ID until this upgrade. The completed installation requires that same ID on every runtime and operator command.

For an existing environment-only platform, back up the database and rehearse the migration with a disposable installation first. Pause writes and confirm the target database, roles, original business values, recipe category, stock label and location ID. From a separate operator shell with both connection URLs run `npm run db:upgrade -- --bind-installation --import-settings`. The explicit import uses the reviewed environment values once. It records the operator database identity and never provisions another owner. Subsequent upgrades use `npm run db:upgrade`. Even an import retry keeps the saved revision. Runtime branding and dashboard choices come from the database.

The separate `culina_config` schema stores its migration ledger, the current revision, module activation and a complete snapshot per audit event. The runtime cannot edit or delete earlier snapshots. Protect historical contact details. The owner write adapter requires a verified session, active owner and matching revision. Open **Overview → Business settings** as an active owner. The profile controls the accent, page background and heading font. Under Branding, confirm a public logo or homepage image with descriptive alternative text. Use static PNG or JPEG up to 2 MiB, 4096 pixels per side and 8 million pixels. Configuration migration 003 stores current WebP images separately from recipe photos. Use the normal operator upgrade for existing configured installations. Install the pinned Sharp native dependencies for the target platform.

An enabled catalog and the corresponding saved navigation entry are both required for `/menu` and `/schedule`. Otherwise the link is hidden and the URL returns 404. Only approved, eligible products and upcoming or ongoing reviewed markets are public. With just overview and production enabled, an owner can still plan batches using existing products, prices and events. Hidden screens and their commands remain unavailable.

Binding adds a separate operator-owned setup schema. Version 1 settings and existing migration histories stay intact. Use matching packages and host files. Existing sessions and in-flight OAuth state expire on upgrade because cookies now bind to the origin, OAuth client and database endpoint. Sign in again. Restart the application if the runtime database changes. For rollback, restore the prior coordinated build, rotate the session key and leave saved settings, activation, recipes and history intact.

An upgrade commits database changes together, then verifies access separately. After an interruption verify the committed state before retrying the same operator command. For an `installed` checkpoint, check both logins and repair grants before retrying. Never replace the binding or reset ownership. Missing or invalid saved settings block startup. Never delete the ledger or fall back to defaults. Run `npm run check:startup` without privileged credentials, check dashboard access and verify the public projection before serving traffic. Keep the new schema and audit on rollback. An older environment-only build ignores saved changes. Check compatibility and original access policy first, or pause traffic for a forward repair or a verified restore into a separate database.

## Vercel deployment from a private export

Use the root of the **exported project** as the Vercel project root. The full repository uses its own root install and build commands. The export contains the application, lockfile, archives and [Vercel configuration](vercel.json). Import the private export as Next.js with no command or output overrides. No package token is needed. The build validates deployment settings without opening a database connection.

For a Neon installation, compare settings before initialization. In a trusted operator shell supply `APP_ORIGIN`, `CULINA_INSTALLATION_ID`, `DATABASE_URL` and `MIGRATION_DATABASE_URL` through the process environment. The optional check reads no local settings file. Replace the example hostname and callback with the direct compute hostname from the intended branch and the exact public callback registered with GitHub. Never pass credentials as arguments.

```sh
npm run check:providers -- ep-synthetic.us-east-2.aws.neon.example https://shop.example/auth/callback
```

The check compares the HTTPS callback, UUID format, database, distinct logins, verified TLS settings and matching direct or pooled runtime host. Use a direct operator connection. Independently verify grants, connectivity, branch identity and variable scopes. Use only the matched Neon runtime aliases or one manual runtime URL. Keep administrator credentials off the web host. The runtime applies the same URL restrictions as the startup check.

1. Initialize storage as above. Keep the site protected until the owner signs in and startup checks pass. Keep the migration login, owner ID and seed settings off Vercel. Use only the restricted runtime role.
2. Enable [Vercel system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables). The starter skips Git Preview builds with the checked-in `ignoreCommand`, which overrides the dashboard's Ignored Build Step. Forced previews and custom environments still fail validation. Keep production credentials scoped to **Production** even with these checks. Use a separate project and disposable database to rehearse a deployment.
3. For the canonical origin, set `APP_ORIGIN` to a stable HTTPS origin or omit it to use `https://` plus `VERCEL_PROJECT_PRODUCTION_URL`. Register that exact origin plus `/auth/callback` with GitHub. Recheck the callback if you add or change domains. Deployment aliases and request headers never select the callback.
4. Set `DATABASE_URL`, `CULINA_INSTALLATION_ID`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and an independent `SESSION_KEY` in Production. Omit business and stock preferences after the operator import. On the protected canonical domain, complete the first sign-in above if needed. Test `/admin` before routing traffic.
5. If GitHub sign-in fails, retry from the canonical site and check the app registration, secret and session key. If membership is missing, verify the signed-in account and active numeric ID in this installation. For a database error, check the restricted login and run `npm run check:startup` in the trusted operator environment. Never change the intended owner or rerun setup to authorize an unknown visitor.

For rollback, return to a compatible verified deployment and its matching environment. Removing a deployment leaves the external database and OAuth application intact. Revoke access and remove only resources confirmed to belong to a discarded test installation.

## Deploy

Run `npm run typecheck`, `npm run build`, and `npm start` with application runtime variables (no operator DB URL, owner ID or seed flag). Use Next.js Node runtime, not static export or edge runtime. Import the independent private repository into Vercel or another Node host, set runtime variables per deployment, run controlled migrations separately before switching traffic, and test sign-in, menu, schedule and dashboard. Never expose secrets via NEXT_PUBLIC_. Use canonical HTTPS host, host-only Secure/HttpOnly/SameSite cookies, trusted forwarding headers, rate limits, and separate origins/databases/secrets for previews. Do not share deployment or cache across installations.

The OAuth code exchange uses state and S256 PKCE bound to an encrypted, expiring cookie and authenticates directly with GitHub. It requests expiring provider tokens and never stores refresh tokens; sign in again after expiry. See [GitHub OAuth web flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps). The encrypted session contains the verified subject and provider access token, expires after at most eight hours, and each request verifies the token via GitHub's user API and looks up active membership on the installation's database. Revocation and role changes take effect on subsequent requests; sign-out clears the browser cookie, not the GitHub authorization grant. Revoke the app in GitHub when needed and rotate SESSION_KEY to invalidate all sessions. No provider token is sent to browser JavaScript. Configure origin/forwarding, ingress rate limiting and log redaction; never log raw headers or callback query strings. Production operator acceptance must test real GitHub OAuth, TLS, cookie policy and database grants.

## Private registry and coordinated upgrades

After a coordinated release actually makes **all nine** packages available, configure a local untracked .npmrc:

```
@sabersams:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Use a least-privilege package-read token through an environment variable/CI secret (GitHub Packages generally requires classic PAT read:packages and access to the private package). For CI use the authorized repository token if package access is explicitly granted. Never commit the token, .npmrc containing credentials or logs. Verify registry integrity and version for every package, replace all nine file references with the same approved exact version (no ranges), regenerate the lockfile with `npm install --package-lock-only --ignore-scripts`, then `npm ci --ignore-scripts`. The source manifest and lockfile record exact versioned development archive pins; they are **not proof of registry availability**. The exported lock pins the packed archive content and public dependencies. Commit the regenerated lock with every coordinated update. Release publication is not part of the starter.

Rehearse upgrades against disposable copies, preserve a verified backup, test the new lock/build, run `npm run db:upgrade` once with the migration role and validate runtime grants/checks, then deploy. For rollback redeploy previous manifest, lock and compatible archives together. Do not downgrade or delete committed migrations; follow a reviewed forward fix or verified restore for incompatible schema changes. Public pages must continue using only the approved projection; no direct public recipe or inventory queries.

## Edit the homepage

As an owner open **Business settings → Website content**. Enter customer-facing locations, contact details, social profiles and weekly hours in the displayed time zone. Use **Save draft and preview** to review a private copy. Confirm **Publish homepage content**, then check the homepage signed out. **Withdraw homepage content** hides those fields while keeping your draft. Reload after a conflict.

Existing descriptions stay public until publication or withdrawal. Upgrade every reader before the first edit. No SQL change is required. After editing, use a compatible reader for rollback. Older validators reject the new fields. Preserve the database and withdrawal history and never rerun the import.

## Configure the public menu and schedule

Enable Catalog and sign in as an owner. In **Business settings → Menu and schedule** choose which pages to show, their link order, the menu sort and the market dates to include. Save the private draft, check each page in preview and confirm publication. Review individual listings in Catalog. The preview and live site both use current approved products and events. Markets disappear at closing time in the business time zone. The next date option includes every remaining stop that day.

Hiding a page removes its links and makes the direct URL return 404. **Withdraw public pages** hides both without changing approvals or the homepage. Preview and republish to restore eligible listings. Disabling Catalog also hides these controls. Upgrade all readers before saving page choices. Older versions reject the added optional settings. The same upgrade and rollback precautions as homepage edits apply.

## Choose a storefront theme

Open **Business settings → Storefront themes** as an owner. Preview Food truck, Bakery, Restaurant, Café or Market vendor. Check the homepage and any visible menu and schedule before confirming. Only published content appears in the private theme preview. Switching themes preserves your business type, colors, background, heading font, images, drafts and listings.

Existing sites keep Classic. Upgrade every reader before applying another theme. No new SQL is required. Earlier readers reject the optional `website.preset` field. To remove that field from the current settings, apply Classic using the updated host. Verify reader compatibility before rolling back and retain the audit history.

## Guided setup for owners

Finish the operator steps under [Database and authentication](#database-and-authentication). For an existing installation, back up first and run `npm run db:upgrade` before starting this version. Configuration migration 004 preserves earlier settings and adds a progress field. Verify startup with the runtime login. Earlier readers reject the new ledger. Keep traffic paused during rollback and restore a matching backup and application in isolation if necessary.

1. Visit `/admin/setup` on the canonical site. If you see the operator handoff, ask the operator to verify access and sign in with the authorized GitHub account. Return here or choose **Business settings → Guided setup**. Only an active owner can view saved values or submit changes.
2. Review the business name, type, time zone and units. Confirm the changes before saving. The name appears on the public site immediately.
3. Keep the current storefront layout or choose another. Saving applies the theme and preserves branding and content.
4. Choose which dashboard modules to show. Overview stays on. Hiding a screen preserves its data. Changing Catalog can hide or restore approved public listings.
5. Save and open the dashboard. Later edits are available through Business settings.

Setup progress belongs to the installation. Any active owner can resume at the last committed step. Unsaved edits stay in the current form. If a connection drops or another owner saves first, reload the page and review the saved values. Never send credentials through the wizard.
