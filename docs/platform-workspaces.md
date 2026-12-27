# Platform dependency resolution

Run `npm ci --ignore-scripts` at the repository root, then `npm run build` to compile the shared code. Both the persistent application in [starter](../starter) and [demo](../apps/demo) resolve all nine Culina imports from this checkout. The version strings match the private workspace manifests. The root lock records local links. No GitHub Packages token, registry configuration, exported archive or separately published dashboard is required. Public third-party dependencies still come from npm.

Run `node --test tests/platform-workspaces.test.mjs` after installation. A mismatched version, archive reference or nested installed copy must be corrected before deployment. When adding a workspace, update the test and consumer manifests intentionally, regenerate the root lock with npm and review that each local dependency still resolves inside the checkout.

## Optional compatibility export

`npm run starter:export -- ../my-food-business` still creates an isolated copy after the build. Only the exporter rewrites dependencies to local archive filenames. The separate [standalone lock](../scripts/standalone/package-lock.json) seeds the export and preserves its public dependencies. Refresh it alongside intentional dependency changes and verify the exported project with a clean install. Do not copy it into the platform workspace.

This change needs no database migration. To revert, restore the previous root manifest and lock, starter manifest and lock location, and exporter together, then reinstall dependencies at the root.
