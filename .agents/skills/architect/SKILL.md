---
name: architect
description: Design Culina application contracts, storage changes or cross-module dependencies before implementation.
---

# Architect

Identify the affected service, server interface, settings version and installation boundary. Use [ADR 007](../../../docs/decisions/007-single-app.md) for platform decisions.

Trace one concrete workflow. Recipe cards belong to kitchen, sales venues and dates to catalog market listings, and batch snapshots to production. Separate storage requirements from screen access and public approval.

Hand the builder a small plan with affected paths, invariants, failure cases, compatibility, rollback and observable acceptance checks. Flag decisions that require an operator.
