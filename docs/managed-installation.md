# Managed installation on Vercel and Neon

Use GitHub Actions to prepare one dedicated Neon database and supply a Vercel project with its restricted connection, installation ID and session key. You can keep the database linked. You don't need a terminal, a local credential file, hand-written SQL or a password generator. The workflow never deploys code or changes traffic.

**Already finished `setup:neon`?** Choose **connect-existing** below. Keep your original backup private. Do not repeat initialization. If the web app already has working runtime settings, keep that deployment on the [local path](vercel-neon.md#use-the-linked-neon-database). The workflow refuses to replace existing Production variables.

## One-time setup

Use a reviewed full GitHub checkout with [the workflow](../.github/workflows/managed-install.yml) on its [default branch](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) and on the branch Vercel builds. Use a dedicated repository or fork per installation. Keep the canonical site protected through first sign-in. Start with a disposable project and synthetic data.

1. In **Vercel**, connect that repository. Set the root to `starter`, enable external workspace sources and system environment variables, and select `main` or `dev` as Production. See [build settings](vercel-neon.md#choose-the-source). Register your stable HTTPS address plus `/auth/callback` with a [GitHub OAuth app](https://github.com/settings/developers). Add `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` to **Production only**. Use `APP_ORIGIN` only to override the default Production origin, without a trailing slash.
2. In the [Neon resource connection](https://neon.com/docs/guides/vercel-managed-integration), leave the database in place. Scope automatic administrator variables to **Development only**, with preview branching off. Keep the owner connection private. Development must be trusted and isolated. Do not pull the connection into your web app or run the app with it. If your integration cannot exclude the owner from hosted environments, stop here. Never rename or delete the owner. The managed workflow will supply Production separately.
3. In **GitHub → Settings → Environments**, create [a protected environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) named `culina-production`. Allow only the reviewed Production branch and configure deployment review where available. Anyone able to change code run with these secrets can exercise provider access. Use the [manual fallback](vercel-neon.md#manual-operator-path) if you cannot protect the runner, source, environment or Development connection.
4. Enter these four items in that GitHub environment. The URLs are dashboard addresses, never database connection strings. Use the shortest practical token lifetime. Keep both keys out of Vercel, workflow inputs, repository files and logs.

| Kind | Name | Value |
| --- | --- | --- |
| Variable | `CULINA_VERCEL_PROJECT` | Project overview URL such as `https://vercel.com/my-team/food` |
| Variable | `CULINA_NEON_BRANCH` | Neon branch URL such as `https://console.neon.tech/app/projects/my-project/branches/br-shop`, or just `my-project/br-shop`. Verify the exact writable Production branch. |
| Secret | `CULINA_NEON_API_KEY` | [Project-scoped Neon key](https://neon.com/docs/manage/api-keys) able to retrieve password-based connections for this project |
| Secret | `CULINA_VERCEL_TOKEN` | [Vercel token](https://vercel.com/account/settings/tokens) for the intended team with project and deployment read access and permission to create Production variables |

By default the database is `neondb` and the initial owner is the personal GitHub repository owner. Set environment variable `CULINA_DATABASE` for a different database. For an organization or a different initial owner, set `CULINA_OWNER_ID` to the intended account's verified numeric GitHub ID. That person must have workflow access and run the workflow themselves. Keep this binding stable. Never select the owner from a browser sign-in.

## Run setup

Open **Actions → Culina managed installation → Run workflow**. Select the same reviewed branch as Vercel Production. Choose an operation and start a new run each time. The default **check** reads provider metadata and requests the Neon connection without opening a database session or writing settings. It cannot test an OAuth secret, database permissions, DNS or TLS to your compute.

| Operation | When to use it |
| --- | --- |
| `install` | New empty dedicated database. Creates the login pair, applies migrations and verifies the deployment through the restricted login. Repeat after an interruption. |
| `connect-existing` | Existing database initialized by `setup:neon` with its original generated roles. Verifies the original owner, UUID, ready checkpoint, permissions and schema. Adds a deployment binding. Creates no new account and preserves business data. |
| `authorize-owner` | Only after deploying with the new settings. Issues a time-limited sign-in for the pinned owner. Repeating invalidates any unfinished attempt. |
| `upgrade` | After first ownership and a tested backup, protect traffic and select a reviewed compatible upgrade. Uses the normal upgrade checks. Verify the result before deploying or reopening traffic. |

Run **install** or **connect-existing**, then **redeploy the same revision to protected Production**. The workflow adds only `CULINA_INSTALLATION_ID`, `SESSION_KEY` and `DATABASE_URL` as [Production secrets](https://vercel.com/docs/rest-api/projects/create-one-or-more-environment-variables). Existing deployments do not pick up new variables. Confirm the correct commit, origin and variables are active. The workflow leaves GitHub OAuth and your resource connection unchanged.

For a pending owner, run **authorize-owner**. Open `/admin/sign-in` on the canonical site, start a new GitHub sign-in and finish within 15 minutes of authorization and 10 minutes of starting sign-in. An existing owner can sign in directly. Complete the setup wizard, verify dashboard and public access and confirm sign-out before opening traffic. Remove provider keys from GitHub and revoke them when no further operations are needed. Fresh keys for the same targets can be used later.

## If a run stops

- **Inputs or project** — Check the actor, environment, dashboard URLs, Git branch and repository. Use **Run workflow** again. GitHub's re-run of a prior job is intentionally disabled.
- **Settings** — Check for shared, preview or duplicate variables, including the integration's unpooled URL. Production must start with just the OAuth pair among Culina credentials. Do not remove a working installation's settings to make this check pass.
- **Database, logins or verification** — Confirm the original target and operation. Neon must support [direct password connections](https://neon.com/docs/reference/api/projects/get-connection-uri) for `neondb_owner` and both generated roles. Allow provider synchronization and retry unchanged. Passwordless OIDC-only databases and custom login pairs are outside this mode. Never reset roles or claim a different database to recover.
- **Publish** — Check write access. Start the same operation again. Culina recognizes its own writes using variable comments and never upserts. It cannot read back Vercel secret values. Protect settings from concurrent changes. For tampering, rotation, lost metadata or a moved project, hold traffic and reconcile the original binding from a backup before continuing.
- **Deployment** — Check the latest Production deployment is ready on the exact workflow revision and newer than the settings. Confirm the canonical site is protected, then request a fresh authorization.

For rollback, stop new runs, revoke provider access, and return to the last compatible revision and matching settings. Keep the database, its `culina_managed` marker, role pair, setup checkpoints and backups. Reverting code does not undo migrations. See [security and recovery](../SECURITY.md) and [verification](verification.md#provider-rehearsal).
