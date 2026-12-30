import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const operatorKeys = [
  "MIGRATION_DATABASE_URL",
  "OWNER_GITHUB_ID",
  "ALLOW_SYNTHETIC_SEED",
  "CULINA_NEON_API_KEY",
  "CULINA_VERCEL_TOKEN",
  "CULINA_NEON_CLIENT_SECRET",
  "CULINA_VERCEL_CLIENT_SECRET",
];
if (operatorKeys.some((key) => process.env[key]))
  throw Error("Remove operator credentials and seed settings before running Next.js");

// Only an independent export contains the packaged dependencies next to the app.
const exported = existsSync(new URL("./culina-packages/", import.meta.url));
export default {
  outputFileTracingRoot: fileURLToPath(new URL(exported ? "./" : "../", import.meta.url)),
  experimental: { cpus: 2 },
  // No broad serverActions.allowedOrigins; use the canonical origin.
};
