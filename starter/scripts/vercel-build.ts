import { canonicalOrigin, legacyPreferences, requireProduction } from "../lib/environment.ts";

// Validate deployment metadata before Next builds. Never connect or migrate at build time.
requireProduction();
canonicalOrigin();
legacyPreferences();
