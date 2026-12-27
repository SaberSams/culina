# Legacy package versioning and release gates

The platform builds from repository sources. Its [migration and promotion plan](framework-migration.md) is independent of the eight-package archive pipeline described here. A standard source installation requires no registry token.

The public repository can stage archives for regression tests. The publication job requires a private repository, so the historical publication procedures below are inactive here. Do not enable them as part of a platform deployment. Archive availability must be checked separately.

## Registry access and installation

Configure the scoped registry in the integrating project's npm configuration:

```ini
@sabersams:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${CULINA_TOKEN}
```

Supply a read-authorized token through the environment or CI secret store. Never commit the token. Grant package access to authorized repositories or users independently. Install exact versions of the required packages and their peers; for example, if 0.1.0 is available:

```sh
npm install --save-exact @sabersams/culina-core@0.1.0
```

Commit the lockfile. Prefer `npm ci` for subsequent installations. Use the same version for all Culina peers and React 19 where required.

## Version baseline and immutable artifacts

The current preparation target is 0.2.0, with 0.2.0-rc.1 as its first prerelease. The previous stable baseline is 0.1.0. Neither a candidate pin nor a merged PR establishes registry availability. The workspace manifests intentionally retain the private 0.1.0-rc.1 placeholder; do not use it to determine installed package versions. The registry, not a GitHub Release entry or the branch name, determines availability. With read access, verify each required package using `npm view @sabersams/culina-core@0.1.0 version` (repeat for required peers).

Package READMEs are included in the archives. A documentation-only change may therefore alter archived integrity. If 0.1.0 has already been published, do not dispatch publication again from a different revision. Do not dispatch publication of historical versions from the new branch. The policy stages the pinned candidate or its corresponding stable version.

## Build a candidate

The workspace source manifests remain private at their development placeholder version. The staging script rewrites temporary manifests only, synchronizes internal peer versions, strips scripts and produces eight archives plus `release.json` with SHA-512 integrity values. Never overwrite a published version.

From the workspace root, use a fresh output directory:

```sh
npm ci --ignore-scripts
npm run check
node scripts/stage-release.mjs 0.2.0-rc.1 ../culina-candidate
npm run test:staged -- ../culina-candidate
node scripts/stage-release.mjs 0.2.0 ../culina-stable
npm run test:staged -- ../culina-stable
```

Use distinct empty output directories. Staging verifies the eight archive names, manifest versions, internal peers and SHA-512 integrity; the staged test installs those exact archives, validates the lockfile, rehearses the 0.1.0 core database upgrade and exercises both standalone profiles. Staging does not publish or verify registry availability. Historical 0.1.0 versions remain supported for adoption and manifest validation.

Review archive contents, manifests and integrity. The CI workflow additionally tests PostgreSQL and uploads staged files for 14 days.

## Prerelease publication

1. Increase `release-candidate.txt` on a reviewed branch targeting `dev`. PRs build and test but do not publish.
2. Once the reviewed increase reaches `dev`, CI stages and verifies the pinned archives. No push or PR can publish.
3. Only after explicit approval, manually dispatch **Culina CI** on dev with the pinned candidate and publishing enabled. To resume an interrupted release, rerun that authorized workflow. Existing identical archives are skipped; checksum collisions must be resolved by issuing a new version.

## Stable publication

Open a separate promotion PR targeting `main` after the preparation changes have been reviewed on `dev`. A promotion PR stages the stable version and cannot publish. Merge only after reviewing the candidate and compatibility notes. A push to main stages the stable archives without publishing. Manually dispatch **Culina CI** on main with candidate `0.2.0` and publish disabled to rehearse. Review the results, then explicitly dispatch that version with publishing enabled only when authorized. Stable artifacts use `latest`. Only the publish job needs package write access.

See the [0.2.0 release and upgrade notes](release-0.2.0.md) for the acceptance and rollback checklist.

## Adoption and rollback

Use a disposable integration checkout for rehearsal. For integrations already declaring all eight Culina dependencies, the optional `scripts/adopt-release.mjs` helper validates the reviewed release manifest and updates exact dependencies and lockfile integrity:

```sh
node /path/to/culina/scripts/adopt-release.mjs /path/to/candidate/release.json --local
```

Run this from the integration checkout, not the Culina repository. Omit `--local` to use published registry artifacts. Never commit local archive paths. Integrations using a subset of packages should install their required peers directly and verify lockfile integrity. Run the integration's independent tests against disposable data.

Retain the previous reviewed version set and lockfile. Revert both together if an upgrade fails. Database changes may require a verified backup restore or forward migration; package rollback alone does not undo committed schema changes.
