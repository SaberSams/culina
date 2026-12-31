# Culina

Culina is a Next.js template for a food business. One application serves the storefront, public menu, market schedule and staff dashboard. The repository root is the project root.

## Try a bakery

Use the checked-out revision with Node.js 24 LTS. No account, secret file or database service is needed for the example.

```sh
npm ci --ignore-scripts
npm run dev
```

Open [the storefront](http://localhost:3000) or [the dashboard](http://localhost:3000/admin). Orchard Lane Bakery has two recipes, six ingredients, price history and two upcoming markets. Try a recipe, follow its product to the menu and view the market schedule. The sample is read-only. Builds regenerate its database from [fictional records](scripts/example.ts). Market dates are relative to the build date. Rebuild to refresh them after both events have passed.

For a production build, run `npm run build` followed by `npm start`. The build compiles one Next.js application. It never connects to your business database.

## Deploy

Import your copy [in Vercel](https://vercel.com/new). Choose **Next.js**, leave Root Directory at **./** and use the default install, build and output settings. For the sample, leave the database and authentication variables unset. Keep Preview free of real credentials.

[Connect your business](docs/vercel-neon.md) when you're ready to save changes. Prepare an empty database once and import the three generated server settings. Neon Auth handles sign-in. Culina checks your active business membership and role.

| Configuration                                                        | What opens                                                                            |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| No database or sign-in settings                                      | The public sample bakery and read-only staff views                                    |
| A prepared `DATABASE_URL`                                            | Your published storefront, with private operations closed until sign-in is configured |
| The prepared URL, `NEON_AUTH_BASE_URL` and `NEON_AUTH_COOKIE_SECRET` | Connected storefront and dashboard for authorized staff                               |

A failed connection never loads example records. Changing the URL selects another prepared installation after a restart or redeploy. It does not copy your business data. Change the Auth settings with the database when moving to another Neon branch.

## Customize

Sign in at `/admin`. A new owner lands in [guided setup](docs/business-configuration.md). Choose the business type, storefront theme and modules. Owners can publish the homepage, menu and markets separately.

Bringing an existing website? Move its reusable components, styles, fonts and images into the new checkout. Keep this repository’s root configuration, lockfile, server routes and database code. Add any missing frontend dependencies individually.

For a custom website, start with [the public shell](app/public-shell.tsx), [styles](app/storefront.css) and [theme presets](lib/public-theme.ts). Keep the approval and visibility checks in [the page renderer](app/store-page.tsx). Put static assets in `public/`. The dashboard and database stay independent of the design.

## Maintain your copy

GitHub template copies have their own history. Review upstream changes before applying them. A clone retaining the original history can fetch updates from a separate upstream remote. Keep business settings and credentials independent for each installation.

- [Architecture](ARCHITECTURE.md) and [module registry](docs/module-registry.md)
- [Database, upgrades and rollback](docs/database.md)
- [Security](SECURITY.md), [verification](docs/verification.md) and [contributing](CONTRIBUTING.md)
- [Apache 2.0 license](LICENSE)
