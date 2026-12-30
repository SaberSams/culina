# Culina roadmap

The [framework tracker](https://github.com/SaberSams/culina/issues/1) records dependencies, acceptance criteria and verification. See the [architecture decision](docs/decisions/005-framework.md) and [migration plan](docs/framework-migration.md) for the proposed transition.

## Existing implementation

The repository contains nine TypeScript workspaces, a Next.js starter, a separate demo and a synthetic reference installation. The dashboard supports overview, inventory, purchasing, recipes, costing, production and catalog. Market listings cover events. Employee scheduling, online ordering, POS and a full reporting suite remain future work.

## Planned milestones

- [27 — Framework foundation](https://github.com/SaberSams/culina/milestone/1) builds the platform directly from the repository.
- [28 — Configuration and modules](https://github.com/SaberSams/culina/milestone/2) adds owner-editable settings and server-enforced activation.
- [29 — Website and themes](https://github.com/SaberSams/culina/milestone/3) adds public content, assets and reusable designs.
- [30 — Installation and onboarding](https://github.com/SaberSams/culina/milestone/4) guides verified owners through safe setup and recovery.
- [31 — Deployment and updates](https://github.com/SaberSams/culina/milestone/5) coordinates independent projects, checks compatibility and rehearses recovery.
- [32 — Production readiness](https://github.com/SaberSams/culina/milestone/6) qualifies a release for explicit approval.

The [package release notes](docs/release-0.2.0.md) describe the earlier distribution model. Historical issue numbers and publication records from the preceding repository are separate from this tracker.
