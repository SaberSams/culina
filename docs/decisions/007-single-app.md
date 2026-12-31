# ADR 007 — A single Next.js template

This replaces the package distribution, separate demo, export and provider installer decisions in ADRs 001, 004, 005 and 006. Preserve the [data lineage](002-database-lineage.md) and role boundaries.

A user cloning the template should see a working food business before connecting infrastructure. Serve the same storefront, routes, dashboard and business functions in both modes. Generate a read-only synthetic database from reviewed fixtures. A prepared database URL switches the app to persistent storage. Never seed a configured URL or fall back to sample records on failure.

Use Neon Auth for sessions and email codes. Keep role enforcement, active membership, audit and publication checks in Culina. Append a user mapping keyed by issuer and user ID to preserve numeric historical actors. The operator links the first owner explicitly. No installer service or privileged HTTP setup route is needed.

Template-generated repositories have independent histories. Operators must review and apply upstream changes, back up each database and rehearse upgrades. A new copy does not subscribe to releases. Verify the default branch before enabling GitHub's template setting. The earlier package and installer documents remain available in [the previous revision](https://github.com/SaberSams/culina/tree/0e90c50d5ac683e0c318ab0678a887e6f4c951d66007304e64c0ada52fb34bec/docs).
