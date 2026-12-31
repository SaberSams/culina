import { linkedNeon, checkNeonLogin } from "./neon.mjs";

// Select storage at request time. Never open a deployment database during a build.
const env = process.env;

// A database integration can inject a second login under a connection name or legacy alias.
const runtimeKeys = ["DATABASE_URL", "NEON_AUTH_COOKIE_SECRET"];
export const integrationKey =
  /(^|_)(DATABASE_URL(_UNPOOLED)?|NEON_AUTH_COOKIE_SECRET|GITHUB_CLIENT_SECRET|SESSION_KEY|PGPASSWORD|POSTGRES_(PRISMA_URL|URL(_NON_POOLING|_NO_SSL)?|PASSWORD)|NEON_API_KEY|VERCEL_TOKEN)$/;
function extraCredentials() {
  return Object.keys(env).filter(
    (key) => !runtimeKeys.includes(key) && integrationKey.test(key) && env[key],
  );
}

// Only an unconfigured checkout runs the built-in example. A partial deployment
// or failed connection must never silently become a public sandbox.
export function exampleMode(source = env) {
  if (source.DATABASE_URL !== undefined || source.CULINA_NEON_PREFIX !== undefined) return false;
  if (
    Object.keys(source).some(
      (key) =>
        integrationKey.test(key) ||
        /^(?:NEON_AUTH_|CULINA_INSTALLATION_ID|OWNER_NEON_ID|ALLOW_SYNTHETIC_SEED)/.test(key),
    )
  )
    throw Error("Incomplete installation. Configure DATABASE_URL or remove persistent settings.");
  return true;
}

// Vercel exposes the production domain in previews too. Never use it as proof of environment.
export function requireProduction() {
  if (env.VERCEL_ENV === "preview")
    throw Error("Remove persistent credentials from this preview to run the built-in example.");
  if (
    env.VERCEL !== "1" ||
    env.VERCEL_ENV !== "production" ||
    (env.VERCEL_TARGET_ENV !== undefined && env.VERCEL_TARGET_ENV !== "production")
  )
    throw Error("Check the production environment for the connected database");
  if (env.CULINA_DEV_ACCENT !== undefined) throw Error("Remove local overrides from Vercel");
  if (env.MIGRATION_DATABASE_URL || env.OWNER_NEON_ID || env.ALLOW_SYNTHETIC_SEED)
    throw Error("Remove operator credentials and seed settings from Vercel");
  return integrationUrl();
}

export function integrationUrl() {
  const extra = extraCredentials();
  if (extra.length || env.CULINA_NEON_PREFIX !== undefined) return linkedNeon(env, extra);
  if (env.DATABASE_URL && URL.canParse(env.DATABASE_URL)) checkNeonLogin(new URL(env.DATABASE_URL));
}

export function hosted() {
  return [
    "VERCEL",
    "VERCEL_ENV",
    "VERCEL_TARGET_ENV",
    "VERCEL_PROJECT_PRODUCTION_URL",
    "VERCEL_URL",
  ].some((key) => env[key] !== undefined);
}
