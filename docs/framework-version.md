# Framework version

Run `npm run framework:version --silent` at the repository root. The [version module](../lib/version.ts) currently reports `0.0.0-dev.0`. Use the Git revision and database migration history to identify a specific development build. The version alone cannot establish compatibility. Test updates against a disposable copy before changing a deployed installation.
