# ADR 002: Fresh installation and adoption

**Status:** Accepted (current architecture).

## Context

New installations must not inherit existing business identities or data. Existing databases require preserved migration history.

## Decision

Install a neutral baseline for fresh databases, provision separately, and support adoption only after a trusted preparation callback and structural verification. Track both origins in an independent checksummed ledger; never rewrite applied migration SQL.

## Consequences

Fresh and adopted databases require regression tests. Block incompatible schema or history, preserve historical stock and identities, and rehearse on disposable copies before upgrading.
