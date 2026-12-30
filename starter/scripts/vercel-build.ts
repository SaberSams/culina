import { endpoint, installationId } from "../lib/installation.ts";
import {
  canonicalOrigin,
  legacyPreferences,
  requireProduction,
  value,
} from "../lib/environment.ts";

// Validate deployment metadata before Next builds. Never connect or migrate at build time.
const linked = requireProduction();
canonicalOrigin();
legacyPreferences();
// A metadata-only build stays possible. Reject an unsafe supplied URL before packaging.
if (linked) installationId();
if (linked || process.env.DATABASE_URL !== undefined)
  endpoint(linked ?? value("DATABASE_URL", undefined, 4000));
