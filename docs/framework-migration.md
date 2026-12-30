# Framework migration plan

[Tracking issue](https://github.com/SaberSams/culina/issues/1) · [Architecture audit](https://github.com/SaberSams/culina/pull/30) · [Decision](decisions/005-framework.md) · [Milestones](https://github.com/SaberSams/culina/milestones)

This plan separates current capabilities from proposed changes. Each issue has its own dependencies, acceptance criteria and checks in the tracker. Start from dev, submit focused PRs back to dev, inspect their actual CI runs and review the combined revision. Promotion to main and release publication require separate explicit approval.

## 27 — Prove the source installation

| Order | Change | Gate and backout |
| --- | --- | --- |
| 27.1–2 | Capture the source and dependency inventory. Decide on the existing platform root, nine workspaces and installation boundary. | Reconcile manifest exports with code and lockfiles. Keep the current passing workflow available as a baseline. |
| 27.3 | Register the persistent application in the root lock. Isolate tarball spec generation and the independent export lock. | A clean npm install links all nine local packages, including dashboard. No token, archive or npm lifecycle hook is required. Reinstall the standalone export separately. Revert the workspace change as a unit if either path fails. |
| 27.4 | Wire root commands, Vercel root and file tracing to the existing Next.js entry. Keep operator commands separate. | Build without a database. Reject preview and operator variables in hosted production. Check the public site, verified sign-in, private photos and all seven modules. The prior export remains the fallback. |
| 27.5 | Exercise the checkout alongside the legacy regression path. Keep exact revision checkout and a read-only CI token. | Test two installations from one build, PostgreSQL races, demo exclusion, production metadata and upgrade behavior. Keep export checks until equivalent assertions pass on the replacement. |
| 27.6 | Report a single prerelease-aware framework version from the same source in the application and operator tools. | Prove metadata works without a Git directory. Do not infer schema compatibility from the version or alter package candidates. |

Retire delivery-only publishing and artifact infrastructure after parity and a reviewed consumer transition. Keep tests for entry boundaries, declaration quality, independent installations and upgrade history even if archive production eventually stops.

## 28 — Make settings authoritative

- **28.1–2** Define a strict schema for identity, business type, description, time zone, supported currency and measurements, hours, contact, assets, theme, locations, enabled features, site and navigation. Introduce ordered migrators, versioned settings, activation records, revisions and an audit trail. Preserve the initial environment snapshot and require explicit review for ambiguous values. Never relabel historical USD amounts or change canonical quantities.
- **28.3–4** Derive descriptors from the implemented overview, inventory, purchasing, recipes, costing, production and catalog services. Reconcile validators in admin, UI, dashboard and DB planning. Reject cycles, unknowns and missing dependencies before activation. Ingredients, receiving and suppliers remain part of existing workflows. Employee scheduling, ordering, POS and full analytics stay out of navigation.
- **28.5–6** Use the same decisions on links, direct requests, actions, photos and public projections. Add owner forms, protected user and role changes, last-owner protection, health and version. Test revocation, competing edits, disabled routes and retained records across restarts. If the new reader fails, hold traffic and restore a compatible reader with the persisted revision intact.

## 29 — Publish a configurable website

- **29.1–2** Implement a typed public view and theme contract. Permit validated palette and font choices. Authorize image writes, enforce byte and dimension limits, verify decoded formats, generate scoped asset keys and require useful alternatives. Keep private images separate.
- **29.3–4** Add drafts, explicit publication and withdrawal for home content, business information, hours, social links and navigation. Reuse the existing evidence-backed menu and market projections. Invalidate approved pages after commit. Check direct disabled pages and stale approvals.
- **29.5–6** Test truck, bakery, restaurant, cafe and vendor presets with sparse and full content. Check keyboard order, focus, screen readers, reduced motion, contrast, zoom and narrow screens. Revert a theme by selecting the previous compatible preset and revision without changing operational records.

## 30 — Onboard without exposing operator credentials

- **30.1–2** Start with a read-only diagnostic distinguishing missing configuration, empty database, interrupted bootstrap, drift and readiness. A separate authenticated operator verifies target identity, backup, TLS, roles, history and permissions. Initialize core, provision, install module storage and verify grants through retryable checkpoints. Confirm runtime access separately.
- **30.3–4** Require out-of-band authorization tied to the installation and verified GitHub account before accepting an owner. Reject replay, timeout, account substitution, conflicting bootstrap and disabled owners. Resume the wizard at business information, theme and module selection, then open the dashboard.
- **30.5–6** Prove supported provider setup with disposable resources. Test denied consent, existing branches, partial setup and lost sessions. If automation cannot safely handle a step, show the operator the next action and resume from read-only verification. No credential-bearing public setup endpoint.

## 31 — Stage, verify and promote independently

1. **31.1** Give each managed installation its own project, canonical origin, production credentials, deployment protection and database. Connect approved main revisions to staged builds. Keep development and preview work on synthetic resources. Independent copies fetch a reviewed upstream revision, reconcile local extensions, run the same checks and explicitly choose when to deploy.
2. **31.2** Record the previous serving revision and deployment ID, intended candidate revision, installation identity, configuration schema, active modules, migration origin, ledger checksums and expected grants. Block automatic domain assignment. Protect staged URLs and background work. A missing or stale result fails the gate.
3. **31.3** Confirm a restorable backup, record its recovery point and rehearse on an isolated copy. Test the old and new binaries against the target history. Current startup checks require exact history. If coexistence is unproven, stop writes, drain older workers and use maintenance mode. Apply only reviewed forward steps with the operator identity. Serialize per installation. Rerun read-only checks using the runtime role.
4. **31.4** Verify the protected candidate responds with the expected revision and readiness, exercise published content and denied private requests, then assign the canonical domain. Recheck origin, auth and health. Redirects to generic sign-in or provider protection are insufficient proof. Do not block healthy installations on another project's failure unless the release itself is defective.
5. **31.5** Before migration, discard a failed candidate. After migration, restore the preceding binary only if compatible. Otherwise keep writes paused, apply a reviewed repair or restore the backup to a separate target, reconcile subsequent writes, verify grants, ledgers and business data, then switch credentials and matching code together. Preserve evidence and the failed database. Recheck routing and promotion settings.
6. **31.6** Rehearse staggered success, one held project, retry and rollback. Compare owners, settings, balances, inventory movements, recipes, prices, approvals, media, audit history and session isolation at every step. Keep evidence free of credentials and private records.

### Provider constraints to verify before automation

| Source | Design consequence |
| --- | --- |
| [Vercel monorepos](https://vercel.com/docs/monorepos) and [build behavior](https://vercel.com/docs/monorepos/monorepo-faq) | Project counts depend on plan. Enable source access outside the root. Confirm same-root projects build on shared changes and check skipped builds and SHA-256 Git import on actual disposable projects. |
| [Vercel Deploy Button](https://vercel.com/docs/deploy-button) | The clone flow creates an independent repository. It does not establish centralized updates or prove ownership. Offer managed project linking separately. |
| [Staged production](https://vercel.com/kb/guide/set-up-a-staging-environment-on-vercel), [promotion](https://vercel.com/docs/deployments/promoting-a-deployment) and [rollback](https://vercel.com/docs/instant-rollback) | Staged production uses production variables. Disable automatic domain assignment, restrict candidate access and test the exact deployment. Promotion does not stop old invocations. Rollback eligibility depends on retained deployments and plan. Database state needs its own recovery. |
| [Neon-managed Vercel integration](https://neon.com/docs/guides/neon-managed-vercel-integration) and [connection pooling](https://neon.com/docs/connect/connection-pooling) | Inspect the chosen branch, injected variables and role. Pooled and direct URLs can represent the same role. Keep the privileged direct login off Vercel. Verify session semantics and connection options before using a pooler. Never create test fixtures by copying production data. |

These are design constraints. Live Git import, provider permissions, real OAuth, custom domains, TLS, pooling behavior and restore times need separate operator acceptance. Neither CI nor this decision provisions external resources.

## 32 — Qualify a release

- **32.1–4** Repeat the clean suite, domain regressions, concurrent writes and induced failures. Review sessions, owner protection, server policies, grants, isolation, redaction and data preservation. Measure bundle size, latency and connection use. Record browser and assistive technology results.
- **32.5–6** Walk through owner, developer and operator guides from a blank checkout. Rehearse clean setup, supported upgrades, failed upgrade and recovery. Archive redacted results by revision with unresolved risks, recovery points and timings.
- **32.7** Prepare the compatibility matrix, license review, release notes, migration steps and go/no-go proposal. Hold any incompatible or untested installation. A release proposal confers no approval to publish or promote.

See [database history](database.md), [security boundaries](../SECURITY.md), [verification](verification.md) and [host integration](next-host.md) for existing behavior.
