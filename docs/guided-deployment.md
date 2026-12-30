# Deploy a new Culina website

This is an experimental path for **a new installation**. It needs a separate trusted Culina installer service. The code alone does not register the integrations or run that service. Use the [protected workflow](managed-installation.md) or [local operator](vercel-neon.md) for an existing site. Leave its database and deployment intact.

## For a business owner

1. Visit your operator’s Culina installer, or choose **Set up my website** in a demo linked to it. Select **Deploy with Vercel**. Choose a hosting plan that permits your use. [Vercel Hobby](https://vercel.com/legal/terms) is limited to personal or non-commercial use.
2. Connect your **personal GitHub account**, keep the suggested project and repository names and deploy. Keep the clone private if it will include private customizations. The first site is a static holding page. In Vercel, continue back to Culina in the same browser. Grant access only to that new project.
3. Connect Neon, choose an organization if asked, then create a fresh project or select a dedicated empty one. This path connects through Neon consent and supplies a restricted login separately. Do not add an automatic Vercel Storage connection to this new project. Leave other integrations as they are.
4. Approve the private GitHub App under the same personal account. Keep the proposed name. Check the owner, website and Neon details. Confirm once to prepare the database and deploy. Providers can charge for these resources.
5. Wait for **Authorize my sign-in**. Select it, then **Sign in with GitHub**. Complete sign-in within 15 minutes of authorization and 10 minutes of starting GitHub login.
6. Name your business, choose **Bakery** and review the suggested theme. Pick dashboard modules. Use the completion links to add a logo, edit website content, publish a menu and open the dashboard. Check the storefront, menu and schedule in a signed-out browser before directing customers there.

This creates a separate installation with its own Git history. It does not import an existing site, copy records, move DNS, publish listings or automatically sync upstream changes. Keep this new URL for sign-in unless the operator also updates the callback and canonical origin.

## Set up the installer once

Use a clean reviewed commit on a trusted Node 24 host. The installer needs a single long-running process and a separate short-lived worker. Do not run it inside the storefront, its Vercel build or the demo. Protect the pilot with an access-controlled HTTPS reverse proxy, restrict access to trusted participants, set request and rate limits, and disable logging of URLs, bodies, headers and cookies. Preserve the original Origin header and prohibit caching. Allow only the intended host. Sessions are in memory, last 45 minutes and require the same process and browser throughout.

| Operator setting | Purpose |
| --- | --- |
| `CULINA_INSTALLER_ORIGIN` | Canonical HTTPS origin, no trailing slash. Only this public value may also go on the demo to enable its link. |
| `CULINA_VERCEL_INTEGRATION` | Slug of a Vercel connected-account integration, with the installer host as its website. |
| `CULINA_VERCEL_CLIENT_ID`, `CULINA_VERCEL_CLIENT_SECRET` | Integration registration with callback at the installer’s `/vercel`. Enable short-lived tokens. Request project settings, project environment and deployment read/write access for the selected project. |
| `CULINA_NEON_CLIENT_ID`, `CULINA_NEON_CLIENT_SECRET` | Neon OAuth registration with callback at `/neon` and organization read, project read and project create scopes. Confirm permission to retrieve direct password connections for the selected project. |

Register [Vercel](https://vercel.com/docs/integrations/create-integration/vercel-api-integrations) and [Neon OAuth](https://neon.com/docs/guides/oauth-integration) before enabling the link. Provider registration and permission approval are external prerequisites. Supply operator settings via a private service manager. From the full checkout, run `npm ci --ignore-scripts`, `npm run build`, then `npm run installer:start`. Proxy the installer origin to loopback port 4310. The service uses the checked-out commit to construct the [Deploy Button source](https://vercel.com/docs/deploy-button/source) and a session-specific [return address](https://vercel.com/docs/deploy-button/callback). Use the operator’s reviewed checkout of SaberSams/culina with a revision available to Vercel.

## Boundaries and recovery

- The clone starts at the repository root with a static output directory. Ordinary full-checkout deployments still select `starter`. Leave the root configuration out of standalone exports.
- The installer verifies the team, newly named project, GitHub source, live alias and revision against Vercel. The [GitHub App manifest](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest) binds the application to that address. GitHub supplies the numeric owner. Only personal accounts are supported. Keep the repository and project under exclusive trusted control. The clone commit differs from upstream, and the installer does not independently attest every copied byte. Do not push changes or change settings during installation.
- Neon OAuth can grant broad access. Use an isolated organization for testing. The picker shows up to 100 projects and uses the default branch, `neondb` and `neondb_owner`. Password-based connections are required. A new project requests PostgreSQL 17. Never choose a live database, a copy of a live branch or a project shared with another business.
- A separate operator process reuses the managed role, migration and identity checks. Only origin, GitHub client credentials, installation ID, session key and the restricted connection reach Production. Authorization is separate and checks the new Production deployment, revision and settings. Only the verified GitHub callback can complete a claim.
- If consent is declined, return to the same installer session and retry. A stalled build can be checked again. On a partial write, retry only with the same targets. If project creation is uncertain, check Neon before starting over. If the session, grant or first sign-in expires, stop and ask the operator to reconcile the project, application, settings and installation binding. Do not start a second initialization against a partially installed database.
- Ending the session discards local access, leaving provider resources in place. Review and revoke unused consent in the provider dashboards. Verify integration-owned settings will be preserved before removal. Preserve the GitHub App for sign-in. Protect the deployment and retain a backup before any live use. To disable this path, remove the demo link setting and stop the service. A code rollback cannot undo database provisioning.

## Verification before rollout

Run `node --test tests/installer.test.mjs tests/installer-browser.test.mjs tests/managed-install.test.mjs` with `CULINA_CHROME` set for layout checks. These use fixtures. Rehearse the full sequence with disposable accounts and synthetic data before enabling business use. Check exact clone source and root settings, actual consent responses and scopes, API permission to create sensitive settings, Neon role synchronization, deployment alias, first-owner login, expired claims, retry after interruption, isolation, backups and cleanup. Pause if any gate fails. See the [provider rehearsal](verification.md#provider-rehearsal).
