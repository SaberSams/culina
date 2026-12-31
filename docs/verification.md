# Verification

Use Node.js 24, a clean checkout and no hosted credentials. Run the following from the repository root.

```sh
npm ci --ignore-scripts
npm run check
npm run build
node scripts/smoke.mjs
```

The combined check runs ESLint, formatting, strict TypeScript and the test suite. The application generates embedded SQL and a disposable in-memory PostgreSQL snapshot. The build must compile one Next.js application. The smoke test starts the production server on loopback and requests the public routes and all seven dashboard screens.

## Responsive layout and accessibility

Set `CULINA_CHROME` to the Chrome or Chromium executable before the smoke test to include the browser pass. CI uses Chrome. Check the public pages, overview and recipes at 390, 820 and 1280 CSS pixels. Verify visible keyboard focus, working skip links, named controls, landmark structure, no horizontal overflow and no browser exceptions. Manually check touch interaction, recipe print sizing, empty views and denied states when editing those flows.

## Persistent installations

The [CI workflow](../.github/workflows/ci.yml) provides a disposable PostgreSQL 17 service on a dynamic loopback port. Only in that isolated environment, run `node --import tsx scripts/check-connected.mjs` and `node --import tsx scripts/check-postgres.mjs` with `CULINA_CI_PORT` set to the service port. The scripts use synthetic data and fixed CI logins. Never point them at a business database.

The connected check prepares two databases, interrupts and resumes setup, upgrades, and starts the same build with each generated configuration. It checks switching with only `DATABASE_URL`, sign-in, logout, origin rejection, session restoration and loss of access on deactivation. Chrome follows first sign-in through business setup and back to the dashboard. A [test-only transport](../tests/fixtures/neon-transport.mjs) simulates the external Neon service. Concurrent sessions check migrations, owner revocation, stock counts, movements and publication revisions.

Before releasing, rehearse a real Neon Auth email-code login, expiry and sign-out in an isolated test project with a trusted domain. Verify cold starts, published pages and private media on the target host. Test rollback with a matching backup. Never use real customer data in CI.
