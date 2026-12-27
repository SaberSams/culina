import { requireProduction, publicConfig } from "../lib/config.ts";

// Validate deployment metadata before Next builds. Never connect or migrate at build time.
requireProduction();
publicConfig();
