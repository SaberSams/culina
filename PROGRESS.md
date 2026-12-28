# Culina progress

**Seven-day goal** — Give mobile food businesses a reusable way to manage recipes and track sales locations, dates and times. Verify that two installations can keep separate menus and schedules.

Record meaningful changes in UTC. Use a revision or issue link when work spans sessions.

| Timestamp            | Milestone                                                              | Status                                                                      | Next Step                                                                                                    |
| -------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 2026-12-28 06:59 UTC | [Module registry](https://github.com/SaberSams/culina/pull/47)         | Merged into `dev` at `8c8bd2d`                                              | Verify [module changes](https://github.com/SaberSams/culina/issues/11) preserve recipes and market listings. |
| 2026-12-28 07:06 UTC | Local installation                                                     | npm registry returned HTTP 403                                              | Verify with cached dependencies locally and a clean install in CI.                                           |
| 2026-12-28 07:13 UTC | [Phase 28.4 verification](https://github.com/SaberSams/culina/pull/48) | Local checks and CI install passed. Chromium startup timed out twice in CI. | Capture startup errors and repeat browser, PostgreSQL and host checks.                                       |
