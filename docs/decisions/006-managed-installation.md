# ADR 006 — Managed installation on Vercel and Neon

> Historical decision. [ADR 007](007-single-app.md) describes the current installation and distribution model. Links below refer to the earlier revision.

Proposed for review. Extends [ADR 005](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/docs/decisions/005-framework.md) for a single dedicated deployment per repository.

## Decision

Run installation and upgrade operations through a manually dispatched GitHub environment. Identify the intended owner by the verified dispatch actor, checked against the repository owner ID or an explicit environment pin. The website only sees its existing runtime settings. Its build and request paths cannot provision databases. Production and preview builds reject installer credentials. Maintain the [local operator](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/docs/vercel-neon.md) and independent export.

Persist an empty, administrator-owned `culina_managed` schema with a comment containing the installation UUID and a fingerprint of repository, immutable Vercel team and project IDs, Neon project, branch, database and owner. PostgreSQL schema comments are visible and contain no secrets. The marker commits with the two roles under the setup lock. An existing local installation can acquire it only through explicit attachment after both logins and the ready checkpoint pass. The original operator still owns the setup ledger, claim procedure and application objects. No change to existing migration history, package APIs or business settings versions.

Neon retains the passwords. Recover the pair from its API, verify TLS, roles, the shared target and grants, then write only restricted settings to Vercel. Write the database URL last. The publication fingerprint identifies earlier writes for recovery. It does not authenticate secret contents. There is no transaction across providers. Protect access to both and stop on conflicts. Authorize separately after a reviewed Production deployment.

## Trade-offs

A Marketplace connection that injects the owner into the web application grants privileges beyond the application contract. Restrict its scope instead. The managed workflow requires trusted Development access and a runner with provider permissions. Neither service key is needed during normal operation. Manual operation remains appropriate if these controls or provider APIs are unavailable. See [operations and rollback](https://github.com/SaberSams/culina/blob/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/docs/managed-installation.md#if-a-run-stops).
