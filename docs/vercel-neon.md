# Deploy one site

## Preview the example

Import your copy as a Next.js project in Vercel. Use the repository root and defaults. Leave database and sign-in settings out of Preview. Visit `/`, `/menu`, `/schedule` and `/admin` to check the example. Each build creates its own synthetic snapshot. This path needs no installer service, package registry token or sign-in provider.

## Move an existing Vercel project

A checkout of this version has no `starter` or `apps/demo` directory. An old project pointing at either directory can fail before it runs npm. Coordinate the change with the production branch. Keep the previous Git revision, project settings and database backup available until verification is complete.

1. Identify the project that owns the intended domain. Retain that project and its database connection. Verify a disposable copy of the new layout first. Do not change the shared build root while other active branches still require the old layout.
2. At cutover, open **Settings → Build and Deployment**. Clear the subdirectory under [Root Directory](https://vercel.com/docs/builds/configure-a-build#root-directory) to use the repository root. Select **Next.js**. Reset custom install, build, output and ignored-build settings to their defaults.
3. For an existing business, follow the [upgrade procedure](database.md#history-and-upgrades) before switching traffic. Replace the previous GitHub OAuth and session settings with the matching Neon Auth settings. Keep the operator login out of all web environments. For a sample-only deployment leave the business settings unset.
4. Deploy the reviewed revision and check the public pages, staff access, database identity and publication state. Once the remaining project is verified, disconnect the old demo project's Git link if it is no longer needed. Check domain and storage dependencies first. No database or project deletion is necessary.

## Connect a fresh business

1. Create a dedicated, empty Neon database. Enable [Managed Better Auth](https://neon.com/docs/auth/quick-start/nextjs-api-only) and [email OTP](https://neon.com/docs/auth/guides/plugins/email-otp) on the same branch. Enable email sign-in and sign-up. Add the intended owner under Auth users. Verify their identity and copy that user's UUID. Grant access by UUID only.
2. Add the exact HTTPS origin of the production site to Neon's trusted domains. Complete [Neon's production checklist](https://neon.com/docs/auth/production-checklist), including email delivery. For a local exercise use a separate development branch with localhost allowed.
3. From a private terminal in your checkout run `npm ci --ignore-scripts` and `npm run setup:neon -- bakery`. The final word names a private setup profile. Use a different name for each installation. Supply the database owner's password-based Neon connection string, the branch Auth URL ending in `/auth` and the verified user UUID. Input is hidden. Review both targets and the intended owner before confirming.
4. The command creates restricted runtime and operator roles, applies the schema and links that one Neon user to the initial owner. It saves a private recovery profile under `~/.culina-bakery/`. Keep `operator.env` offline in secure storage. Import only `vercel.env` into Vercel **Production**. For local development on a disposable database, copy that export to a new, ignored `.env.local`. Keep it out of source control. Never put operator settings in the Next.js process.
5. Redeploy, then visit `/admin`. Request a code by email and sign in. New owners land at `/admin/setup`. Review the business name, time zone, theme and modules, then publish your own content. An unlisted user can never become the first owner simply by signing in.

The three generated settings are a restricted `DATABASE_URL` including its installation identifier, the branch's `NEON_AUTH_BASE_URL` and a fresh `NEON_AUTH_COOKIE_SECRET`. Use a unique cookie secret for each installation. The app uses Vercel's production project URL or `http://localhost:3000` locally. Set `APP_ORIGIN` for a custom domain, other port or other host. Use a canonical origin without a path or trailing slash.

### Already linked through Vercel

Keep the database. Check which roles and environments the [Neon integration](https://neon.com/docs/guides/vercel-managed-integration) supplies. The default database owner is too privileged to run the website. Scope owner credentials away from the web runtime and set the restricted URL from the export. A legacy integration supplying a matching restricted role and multiple connection aliases also needs the original `CULINA_INSTALLATION_ID`. Never mix credentials for different projects. Keep Production variables out of previews.

### Switching databases

Use the entire exported runtime URL. Stop the previous process, switch server variables together and start a new process. If the database was prepared for a different Auth branch, use that branch's URL, a different cookie secret and its trusted origin. A vanilla Postgres database needs the Culina schema first. [Operator setup](database.md) covers existing restricted roles and upgrades. Hosted reads and builds never initialize databases.

### Troubleshooting

| Symptom | Next check |
| --- | --- |
| Sample banner still appears | Check the environment scope and restart or redeploy. |
| No sign-in form | Check the Auth URL and cookie secret. Confirm the site origin is trusted. |
| No email code | Verify email OTP and delivery settings on the chosen branch. |
| Signed in without dashboard access | Compare the Neon user UUID, Auth URL and active membership. Never promote a visitor based on an email match. |
| Setup stopped midway | Retry the same command, profile and original inputs. Preserve both roles, the private profile and the installation record. |
| Incompatible target | Check the runtime URL, installation identity and schema version with the operator. Restore a verified matching deployment if necessary. |
