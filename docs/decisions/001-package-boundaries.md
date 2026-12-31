# ADR 001: Package boundaries

> Historical decision. [ADR 007](007-single-app.md) describes the current installation and distribution model. Links below refer to the earlier revision.

**Status:** Accepted (current architecture).

## Context

Food-business management modules need reusable contracts that can be integrated into independently deployed applications.

## Decision

Use npm workspaces to maintain eight ESM packages with explicit exports and coordinated restricted distribution. Keep business-specific settings, provider configuration, routing and credentials at integration boundaries. Verify published artifacts outside the workspace.

## Consequences

Separate packages permit selective imports but require peer version alignment, release integrity checks and compatibility tests. Revisit package boundaries when a demonstrated dependency or runtime requirement justifies it.
