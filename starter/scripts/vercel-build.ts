import { endpoint } from "../lib/installation.ts";
import {
  canonicalOrigin,
  legacyPreferences,
  requireProduction,
  value,
} from "../lib/environment.ts";

// Validate deployment metadata before Next builds. Never connect or migrate at build time.
requireProduction();
canonicalOrigin();
legacyPreferences();
// A metadata-only build stays possible. Reject an unsafe supplied URL before packaging.
if (process.env.DATABASE_URL !== undefined) endpoint(value("DATABASE_URL", undefined, 4000));
