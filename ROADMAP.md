# Maintenance roadmap

Culina's current capabilities are described in the [package documentation](README.md#packages). This roadmap describes priorities, not delivery commitments.

## Implemented baseline (v0.1.0)

- Eight ESM packages with explicit exports, coordinated packing and isolated consumer checks.
- Neutral PostgreSQL initialization, provisioning and adoption with migrations 001 and 002.
- Inventory movements, UUID retry protection, physical counts, purchasing, receiving and recipe revision workflows.
- Authorization helpers, reviewed catalog publication, costing and reusable React controls.

## Prepared for v0.2.0

- Configurable dashboard, reusable module screens and authorized commands.
- Explicit optional module initialization and independent installation checks.
- Standalone packed reference environment and release rehearsal.

See the [release notes](docs/release-0.2.0.md) for compatibility and upgrade requirements.

## Proposed next milestones

Phase 24 is complete ([tracking issue](https://github.com/SaberSams/culina/issues/26)). Track the private dashboard package, generic starter and coordinated release readiness in [Phase 25](https://github.com/SaberSams/culina/issues/44). See the [package architecture decision](docs/decisions/004-dashboard-package.md).

- **Reliability:** strengthen transactional and concurrent operation regression coverage.
- **Generalization:** evaluate production workflows beyond market listings and whole-piece packaging.
- **Developer experience:** maintain public API references, integration examples and upgrade instructions.
- **Security:** review authorization, data boundaries, dependency updates and release permissions.
- **Compatibility:** preserve deterministic conversions, migration history and stable package contracts.
- **Distribution:** validate coordinated package artifacts, integrity and reproducible installation.

Proposed features and implementation milestones belong in the repository issue tracker. Prioritize work by demonstrated requirements and review changes independently of any integrating application.
