# Culina dashboard demo

This private Next.js workspace builds against the nine packages in the same Git revision. No registry token, archive export or separate repository is required. The demo is outside the package release set.

## Deploy the public sandbox

1. Import the Culina repository in Vercel. Use a branch containing this directory. After merge, select `dev` for a dedicated demo project until the phase is promoted.
2. Set the project name to `culina-demo`, framework to **Next.js**, root directory to **apps/demo** and enable **Include source files outside of the Root Directory**. Leave command and output overrides off. [vercel.json](vercel.json) installs from the repository lockfile and builds the shared packages before Next.js. The build uses Webpack. No environment variables are needed.
3. Open the deployment at `/`. Start with **Review shopping list**, receive the missing tomatoes, bake the order and open the market menu. Adjust the price in Costing. Reset or reload to start over. Try scaling to 48 slices before receiving supplies.
4. Confirm `/admin` and `/auth/login` return 404. The public build excludes the connected routes. The sample uses the shared shell, panels and metrics with browser-only calculations. It never stores changes or reads business data.

For local use, run the following from the repository root with Node 24 and npm.

```sh
npm ci --ignore-scripts
npm run demo:build
npm run start --workspace apps/demo
```

For development, run `npm run build` followed by `npm run dev --workspace apps/demo`. Rebuild shared packages after editing them. To smoke test a production build, stop the local server, set `CULINA_CHROME` to a Chromium executable and run `node scripts/check-demo.mjs`. The check uses loopback port 36427.

For [Vercel previews](../../docs/vercel-neon.md#keep-previews-synthetic), use this sandbox without persistent settings. The hosted build rejects connected mode outside Production and rejects known installation credentials in sandbox mode. Check scopes and integrations before building. A build failure cannot undo credential exposure.

## Optional persistent dashboard

Use this only for a dedicated synthetic installation. The sandbox remains separate at `/`. The connected build also exposes the real starter routes at `/admin`, `/menu` and `/schedule`. Public menu and schedule records are visible to visitors after approval. Owner access requires GitHub OAuth and an active provisioned account.

1. Reserve a stable HTTPS origin. Follow the [starter setup](../../starter/README.md) with a fresh PostgreSQL database, restricted runtime role and separate operator role. Copy [the environment example](../../starter/.env.example) to `starter/.env.local` locally. Register the GitHub OAuth callback at `https://YOUR-DOMAIN/auth/callback`. Use the same canonical origin without a trailing slash for `APP_ORIGIN`.
2. After the root install and package build, change to `starter` and follow the [first owner procedure](../../starter/README.md#database-and-authentication) through `db:init`, `db:authorize-owner`, verified GitHub sign-in and a passing `npm run check:startup`. The root workspace provides the dependencies. For a disposable installation only, follow the starter instructions for optional sample data. Run future upgrades separately with `npm run db:upgrade` before directing traffic to the new build.
3. Set **Production** variables in Vercel for this demo project only. Set `CULINA_DEMO_CONNECTED=1`, `CULINA_INSTALLATION_ID`, `APP_ORIGIN`, `DATABASE_URL` (restricted role with `sslmode=verify-full`), `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `SESSION_KEY` (32 random bytes in hex). The connected routes use saved business settings. For an older environment-only installation, follow the [one-time import instructions](../../starter/README.md#persistent-settings-and-upgrades) first. Keep `MIGRATION_DATABASE_URL`, `OWNER_GITHUB_ID` and seed controls off Vercel. Leave previews in sandbox mode without secrets.
4. Redeploy and test sign-in, sign-out, inventory, menu and schedule at that origin. Check forwarding, secure cookies, rate limits and provider TLS. The build does not migrate or test the database. An unauthorized browser must reach the sign-in page from `/admin`. There is no demo identity or authentication bypass.

To return to sandbox mode, remove the connected flag and runtime secrets, then rebuild. Restrict or remove older connected deployments and rotate credentials if retiring the installation. Roll back to a previously verified compatible build without reverting database history.
