# Rehearse a Vercel and Neon installation

Start with a reviewed revision and synthetic data. Give each installation its own Vercel project, HTTPS origin, GitHub OAuth app, Neon database, logins, installation UUID and session key. Record the project, branch and compute IDs privately before granting access. Culina does not create cloud projects, migrate during a build or switch traffic.

For a full GitHub checkout, [managed installation](managed-installation.md) can keep the resource linked and configure Production through GitHub Actions. It requires provider access and an isolated Development connection. For an independent export or a local operator, follow the instructions below.

## Choose the source

| Source | What Vercel follows | Project settings |
| --- | --- | --- |
| [Connect an existing Git repository](https://vercel.com/docs/git) | The selected repository and production branch. Each connected project can build subsequent pushes. Review shared changes before they reach that branch. | Keep the entire checkout. Set Root Directory to `starter` and enable [source files outside the root](https://vercel.com/docs/monorepos/monorepo-faq). |
| [Deploy Button clone](https://vercel.com/docs/deploy-button/source) or an independent copy | A new repository in the recipient's account. Upstream fixes require deliberate integration into that copy. | Copy the **whole repository** with its root lockfile and workspaces. Apply the same `starter` settings. Copying just that folder omits dependencies. |
| [Standalone export](../starter/README.md#from-culina-checkout-to-independent-project) | The separate private repository with its pinned archives. | Use the export root and its [own commands](../scripts/standalone/vercel.json). |

Use Next.js, Node 24, system variables and the checked-in [source build commands](../starter/vercel.json) for a full checkout. Leave output overrides off. Confirm GitHub access, the [SHA-256 revision](https://vercel.com/changelog/github-sha-256-repositories-are-now-supported-on-vercel) and production branch in Vercel. If access is denied, stop the import and review any partial project. A local checkout does not establish an ongoing Vercel connection.

## Use the linked Neon database

Use the **empty, dedicated database** already provisioned for this installation. You do not need to create another database, paste SQL or generate passwords. For an existing Culina installation use [upgrade and recovery](platform.md#update-and-recovery). Never run the setup command from a web request, build or shared terminal.

### Initialize from a trusted computer

1. In Neon, confirm the intended project, writable branch, compute and database. Open **Connect** for the administrator of that database. Use a password-based PostgreSQL URL for the standard `ep-….neon.tech` host. Both pooled and direct inputs are supported. A passwordless [OIDC URL](https://neon.com/docs/guides/vercel-oidc) alone cannot create the logins.
2. Check out the reviewed revision matching the deployment. In a private terminal at the repository root run the following with Node 24. The same commands work in a standalone export.

```sh
npm ci --ignore-scripts
npm run setup:neon
```

3. Paste the connection string at the hidden prompt. If you already supplied `DATABASE_URL_UNPOOLED` through a trusted local shell it is used instead. All three answers are hidden while you type. Press Enter once per answer. If the GitHub ID prompt appears on paste, the URL was accepted. Do not paste it again. Enter the intended owner's independently verified numeric GitHub ID (the `id` field at `https://api.github.com/users/USERNAME`). A blank or invalid ID prompts again. Press Ctrl+C to cancel before confirmation. Check the displayed host, database and ID before typing `yes` and pressing Enter. If the summary is missing or incorrect, press Ctrl+C. Do not paste secrets into command arguments, screenshots or support messages.
4. The command generates two SQL logins and their passwords, an installation UUID and a session key. The administrator provisions only the logins and grants. That connection closes before the operator runs the standard installation checkpoints and verifies storage through the restricted runtime login. This step leaves the first owner pending.
5. Secure the private folder `~/.culina-default/` (on Windows, `$HOME\.culina-default`). Back it up securely. Files contain plaintext secrets. Use a private OS account with restrictive home directory permissions, especially on Windows where POSIX modes do not enforce ACLs. Keep `operator.env` off Vercel. The original administrator URL is never written there. For another installation use a distinct profile, for example `npm run setup:neon -- kitchen2`, and append that name after `--authorize-owner` below.

### Connect Production

Use the row that matches your provider. Keep the persistent app rooted at `starter` in a full checkout. Verify the production branch and remove credentials from previews **before** deploying.

| Connection | What to do in the provider dashboard |
| --- | --- |
| [Neon-managed integration](https://neon.com/docs/guides/neon-managed-vercel-integration) with role selection | Under **Integrations → Manage → Settings → Default database and role**, choose the existing database and the `culina_runtime_…` login reported by setup. Keep the integration's URL pair. Copy only `CULINA_INSTALLATION_ID` and `SESSION_KEY` from `vercel.env` into Production. If the variable names start with `FOOD_`, also set `CULINA_NEON_PREFIX=FOOD`. |
| [Vercel Marketplace](https://neon.com/docs/guides/vercel-managed-integration) supplies `neondb_owner` and has no restricted role selector | Keep the database and its owner. Stop injecting administrator credentials into the web project. If needed [disconnect just the resource from that project](https://vercel.com/docs/cli/integration#vercel-integration-resource-disconnect). Do **not** delete storage, remove the integration from the team or rename the owner. Import all three entries from `vercel.env` into Production. They point to the same database using the restricted login. |

Add `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Register the stable HTTPS origin plus `/auth/callback` in your [GitHub OAuth app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app). Set `APP_ORIGIN` without a trailing slash if overriding the production domain. Redeploy with the canonical site protected. Run [check:startup](platform.md#check-installation-readiness) with the runtime settings only and expect `claim` before first sign-in.

### Verify the owner

From the same local account and checkout run:

```sh
npm run setup:neon -- --authorize-owner
```

Confirm the original ID and target. Open `/admin/sign-in` on the protected canonical site and complete GitHub sign-in within 15 minutes of authorization and 10 minutes of starting sign-in. Confirm `check:startup` reports `ready` before opening traffic. A retry of initialization never authorizes an owner.

### Retry safely

Repeat setup with the same profile, administrator endpoint, ID and preferences after an interruption. Generated credentials are saved before the first database commit. If a role already exists, setup cannot change its password or grants. A different target, missing profile, nonempty database or unknown role needs operator review. Preserve the original profile and checkpoints. If a previous deployment received administrator credentials, review access and rotate any exposed secrets with the provider.

The linked path requires matching `DATABASE_URL` and `DATABASE_URL_UNPOOLED`. Standard `PG*` and legacy `POSTGRES_*` credential aliases must describe the same login, database and compute. Culina uses the direct endpoint for its own pool and enforces `sslmode=verify-full` even when the integration supplied `require`. It never connects through a no-SSL alias. Mixed logins, extra connections, public prefixes and conflicting driver options stop the build.

## Manual operator path

If you already have a dedicated pair of restricted SQL logins, retain them. See [Neon role management](https://neon.com/docs/manage/roles) for provider-specific password rules. The local PostgreSQL `\password` example in the starter does not work on Neon. The operator needs database CREATE, public schema CREATE and permission to grant USAGE. The application login must have no administrative membership, ownership or CREATE privileges.

1. In a trusted operator shell set `MIGRATION_DATABASE_URL` for the direct operator login and `DATABASE_URL` for the restricted runtime login. Use the same database and compute, URL-encoded credentials, port 5432 and [verified TLS](https://neon.com/docs/security/security-checklist) with `sslmode=verify-full` on both. Start with two direct URLs. Before using a [pooled runtime](https://neon.com/docs/connect/connection-pooling), test driver startup options, search path, timeouts, transaction behavior and concurrency on a disposable target.
2. Set the stable HTTPS `APP_ORIGIN` without a trailing slash and a fresh UUID v4 as `CULINA_INSTALLATION_ID`. Register that origin plus `/auth/callback` with [GitHub](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app). For Vercel's generated domain use the production domain, never a deployment alias or request header.
3. After the [source build](platform.md#build), copy the direct hostname from the intended branch's connection panel and the callback from GitHub. Replace both public examples below. Keep credentials out of arguments.

```sh
npm --prefix starter run check:providers -- ep-synthetic.us-east-2.aws.neon.example https://shop.example/auth/callback
```

The optional offline check reads the shell only. It compares the supplied settings, including distinct decoded logins, matching database names, standard direct or corresponding runtime `-pooler` hosts and the exact callback. A match cannot prove branch ownership, TLS negotiation, grants, consent or variable scope. Independently confirm project and branch IDs. Use the [operator setup](platform.md#configure-an-installation) for the live session comparison, `db:init` and owner authorization. Keep real traffic off until the protected site completes sign-in and `check:startup` reports `ready`.

## Keep previews synthetic

Both persistent projects use Vercel's [Ignored Build Step](https://vercel.com/docs/project-configuration/vercel-json#ignorecommand) to skip Git builds when `VERCEL_ENV=preview`. Vercel can show these deployments as canceled. The checked-in command overrides the dashboard's ignore command. Production still builds from whichever branch the project tracks. Missing environment metadata or a forced Preview build still fails preflight. For a browsable PR preview use the separate demo project.

| Environment | Allowed settings |
| --- | --- |
| Persistent Vercel project, **Production only** | Restricted `DATABASE_URL`, `CULINA_INSTALLATION_ID`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, independent `SESSION_KEY` and optionally `APP_ORIGIN`. If omitted, verify the production domain matches the reviewed origin. |
| Operator shell only | Direct `MIGRATION_DATABASE_URL`, verified numeric `OWNER_GITHUB_ID` and initial business preferences. Keep seed controls off Vercel. |
| Preview, Development and custom environments | No persistent app credentials. In managed mode reserve Development for the trusted resource connection and keep it out of app processes. Use a separate [public sandbox](../apps/demo/README.md#deploy-the-public-sandbox) rooted at `apps/demo`, without `CULINA_DEMO_CONNECTED`, OAuth credentials or database integration. Confirm `/admin` and `/auth/login` return 404. |

Inspect project, team, branch and integration [variable scopes](https://vercel.com/docs/environment-variables) before any build. Redeploy after changes. The [production domain](https://vercel.com/docs/environment-variables/system-environment-variables) can appear in previews. The persistent build rejects those environments. Build checks cannot protect credentials already delivered to untrusted code. Remove unrelated credentials at their source. Inspect masked aliases without copying values into build logs.

## Stop and recover

- **Consent denied** — Leave access unchanged. Review the requested account and repository before retrying. Denied GitHub sign-in leaves the initial owner pending. Follow [owner recovery](platform.md#first-owner-recovery).
- **Branch collision** — If `vercel-dev` already exists, record its owner, project, parent and consumers. Leave it intact. Opt out of automatic branch creation and use the manual path on a new synthetic project. The [Neon-managed integration](https://neon.com/docs/guides/neon-managed-vercel-integration) can copy the default branch into development. The [Vercel-managed integration](https://neon.com/docs/guides/vercel-managed-integration) can supply database access to previews. Never branch real data into a rehearsal.
- **Automation unavailable or plan limit reached** — Follow the [local setup](platform.md#configure-an-installation) with [local PostgreSQL roles](../starter/README.md#database-and-authentication), Node, npm and a GitHub OAuth app for `http://localhost:3000/auth/callback`. Skip the Neon-specific check. This path requires no paid hosting, integration, custom domain or provider token. The sandbox also works without OAuth.
- **Partial setup or rollback** — Stop traffic and review the [last checkpoint](platform.md#resume-setup). Restore the previous compatible build and matching settings. A deployment rollback leaves PostgreSQL intact. Rotate exposed credentials, remove test assignments at their source and verify a clean build. Inventory callbacks, grants, deployments, connections and branches by ID. Revoke or remove only approved disposable resources from this run. Preserve shared resources, history and backups. Verify [branch cleanup](https://neon.com/docs/guides/vercel-branch-cleanup) separately. Neon-managed preview cleanup checks for deleted Git branches on a subsequent preview deployment. Vercel-managed cleanup depends on deletion of the last associated deployment.

## Capacity and remaining verification

Reviewed 2026-12-29. [Vercel limits](https://vercel.com/docs/limits) list 25 Hobby or 150 Pro projects per connected repository. [Hobby](https://vercel.com/docs/limits/fair-use-guidelines) is for personal, non-commercial use. [Neon Free](https://neon.com/docs/introduction/plans) lists 100 projects, 10 branches per project, 100 CU-hours per project per month and 1 GB of database storage per project with a 20 GB total cap. Recheck entitlements and available capacity before creating anything.

[Automated rehearsals](verification.md#provider-rehearsal) use fixtures. Before rollout verify actual Git consent and revision, scopes including integration overrides, certificate and hostname validation, branch identity, effective privileges, protected OAuth redirects and cookies, runtime readiness, recovery and cleanup on disposable provider resources. Retain redacted results and resource ownership records.
