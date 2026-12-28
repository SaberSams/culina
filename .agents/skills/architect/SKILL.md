---
name: architect
description: Design Culina workspace contracts, storage changes or cross-module dependencies before implementation.
---

# Architect

Identify the affected service, public export, settings version and installation boundary. Use [ADR 005](../../../docs/decisions/005-framework.md) for platform decisions.

Trace one concrete workflow. Recipe cards belong to kitchen, sales venues and dates to catalog market listings, and batch snapshots to production. Separate storage requirements from screen access and public approval.

Hand the builder a small plan with affected paths, invariants, failure cases, compatibility, rollback and observable acceptance checks. Flag decisions that require an operator.
