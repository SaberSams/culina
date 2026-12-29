# Rehearse a Vercel and Neon installation

Start with a reviewed revision and synthetic data. Give each installation its own Vercel project, HTTPS origin, GitHub OAuth app, Neon database, logins, installation UUID and session key. Record the project, branch and compute IDs privately before granting access. Culina does not provision resources, request provider access, migrate during a build or switch traffic.

## Choose the source

| Source | What Vercel follows | Project settings |
| --- | --- | --- |
| [Connect an existing Git repository](https://vercel.com/docs/git) | The selected repository and production branch. Each connected project can build subsequent pushes. Review shared changes before they reach that branch. | Keep the entire checkout. Set Root Directory to `starter` and enable [source files outside the root](https://vercel.com/docs/monorepos/monorepo-faq). |
| [Deploy Button clone](https://vercel.com/docs/deploy-button/source) or an independent copy | A new repository in the recipient's account. Upstream fixes require deliberate integration into that copy. | Copy the **whole repository** with its root lockfile and workspaces. Apply the same `starter` settings. Copying just that folder omits dependencies. |
| [Standalone export](../starter/README.md#from-culina-checkout-to-independent-project) | The separate private repository with its pinned archives. | Use the export root and its [own commands](../scripts/standalone/vercel.json). |

Use Next.js, Node 24, system variables and the checked-in [source build commands](../starter/vercel.json) for a full checkout. Leave output overrides off. Confirm GitHub access, the [SHA-256 revision](https://vercel.com/changelog/github-sha-256-repositories-are-now-supported-on-vercel) and production branch in Vercel. If access is denied, stop the import and review any partial project. A local checkout does not establish an ongoing Vercel connection.

## Prepare the database manually

Use a fresh empty database on a dedicated Neon branch. Skip Marketplace automation. The default database administrator and [roles created through the console or API](https://neon.com/docs/manage/roles) can have elevated membership. Use the administrator only to provision two plain SQL logins. In `psql`, connected directly to the new database (called `food_starter` here) over verified TLS as its administrator, run once with independent passwords.

```sql
CREATE ROLE food_migrator LOGIN;
\password food_migrator
CREATE ROLE food_runtime LOGIN;
\password food_runtime
REVOKE CONNECT ON DATABASE food_starter FROM PUBLIC;
GRANT CONNECT, CREATE ON DATABASE food_starter TO food_migrator;
GRANT CONNECT ON DATABASE food_starter TO food_runtime;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CREATE ON SCHEMA public TO food_migrator;
GRANT USAGE ON SCHEMA public TO food_migrator WITH GRANT OPTION;
```

The operator owns the objects it creates and can grant schema usage to the runtime. Neither login should have role memberships or administrative privileges. Stop on a name collision or grant error. Close the administrator session. Never supply the administrator URL to Culina.

1. In a trusted operator shell set `MIGRATION_DATABASE_URL` for the direct operator login and `DATABASE_URL` for the restricted runtime login. Use the same database and compute, URL-encoded credentials, port 5432 and [verified TLS](https://neon.com/docs/security/security-checklist) with `sslmode=verify-full` on both. Start with two direct URLs. Before using a [pooled runtime](https://neon.com/docs/connect/connection-pooling), test driver startup options, search path, timeouts, transaction behavior and concurrency on a disposable target.
2. Set the stable HTTPS `APP_ORIGIN` without a trailing slash and a fresh UUID v4 as `CULINA_INSTALLATION_ID`. Register that origin plus `/auth/callback` with [GitHub](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app). For Vercel's generated domain use the production domain, never a deployment alias or request header.
3. After the [source build](platform.md#build), copy the direct hostname from the intended branch's connection panel and the callback from GitHub. Replace both public examples below. Keep credentials out of arguments.

```sh
npm --prefix starter run check:providers -- ep-synthetic.us-east-2.aws.neon.example https://shop.example/auth/callback
```

The optional offline check reads the shell only. It compares the supplied settings, including distinct decoded logins, matching database names, standard direct or corresponding runtime `-pooler` hosts and the exact callback. A match cannot prove branch ownership, TLS negotiation, grants, consent or variable scope. Independently confirm project and branch IDs. Use the [operator setup](platform.md#configure-an-installation) for the live session comparison, `db:init` and owner authorization. Keep real traffic off until the protected site completes sign-in and `check:startup` reports `ready`.

## Keep previews synthetic

| Environment | Allowed settings |
| --- | --- |
| Persistent Vercel project, **Production only** | Restricted `DATABASE_URL`, `CULINA_INSTALLATION_ID`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, independent `SESSION_KEY` and optionally `APP_ORIGIN`. If omitted, verify the production domain matches the reviewed origin. |
| Operator shell only | Direct `MIGRATION_DATABASE_URL`, verified numeric `OWNER_GITHUB_ID` and initial business preferences. Keep seed controls off Vercel. |
| Preview, Development and custom environments | No persistent installation variables. Use a separate [public sandbox](../apps/demo/README.md#deploy-the-public-sandbox) rooted at `apps/demo`, without `CULINA_DEMO_CONNECTED`, OAuth credentials or database integration. Confirm `/admin` and `/auth/login` return 404. |

Inspect project, team, branch and integration [variable scopes](https://vercel.com/docs/environment-variables) before any build. Redeploy after changes. The [production domain](https://vercel.com/docs/environment-variables/system-environment-variables) can appear in previews. The persistent build rejects those environments. Build checks cannot protect credentials already delivered to untrusted code. Remove extra pooled, direct, prefixed and legacy database variables at their source.

## Stop and recover

- **Consent denied** — Leave access unchanged. Review the requested account and repository before retrying. Denied GitHub sign-in leaves the initial owner pending. Follow [owner recovery](platform.md#first-owner-recovery).
- **Branch collision** — If `vercel-dev` already exists, record its owner, project, parent and consumers. Leave it intact. Opt out of automatic branch creation and use the manual path on a new synthetic project. The [Neon-managed integration](https://neon.com/docs/guides/neon-managed-vercel-integration) can copy the default branch into development. The [Vercel-managed integration](https://neon.com/docs/guides/vercel-managed-integration) can supply database access to previews. Never branch real data into a rehearsal.
- **Automation unavailable or plan limit reached** — Follow the [local setup](platform.md#configure-an-installation) with [local PostgreSQL roles](../starter/README.md#database-and-authentication), Node, npm and a GitHub OAuth app for `http://localhost:3000/auth/callback`. Skip the Neon-specific check. This path requires no paid hosting, integration, custom domain or provider token. The sandbox also works without OAuth.
- **Partial setup or rollback** — Stop traffic and review the [last checkpoint](platform.md#resume-setup). Restore the previous compatible build and matching settings. A deployment rollback leaves PostgreSQL intact. Rotate exposed credentials, remove test assignments at their source and verify a clean build. Inventory callbacks, grants, deployments, connections and branches by ID. Revoke or remove only approved disposable resources from this run. Preserve shared resources, history and backups. Verify [branch cleanup](https://neon.com/docs/guides/vercel-branch-cleanup) separately. Neon-managed preview cleanup checks for deleted Git branches on a subsequent preview deployment. Vercel-managed cleanup depends on deletion of the last associated deployment.

## Capacity and remaining verification

Reviewed 2026-12-29. [Vercel limits](https://vercel.com/docs/limits) list 25 Hobby or 150 Pro projects per connected repository. [Hobby](https://vercel.com/docs/limits/fair-use-guidelines) is for personal, non-commercial use. [Neon Free](https://neon.com/docs/introduction/plans) lists 100 projects, 10 branches per project, 100 CU-hours per project per month and 1 GB of database storage per project with a 20 GB total cap. Recheck entitlements and available capacity before creating anything.

[Automated rehearsals](verification.md#provider-rehearsal) use fixtures. Before rollout verify actual Git consent and revision, scopes including integration overrides, certificate and hostname validation, branch identity, effective privileges, protected OAuth redirects and cookies, runtime readiness, recovery and cleanup on disposable provider resources. Retain redacted results and resource ownership records.
