import { linkedNeon, checkNeonLogin } from "./neon.mjs";

// Shared by the Next.js demo config and the platform, including before workspaces build.
const env = process.env;

// A database integration can inject a second login under a connection name or legacy alias.
const runtimeKeys = ["DATABASE_URL", "GITHUB_CLIENT_SECRET", "SESSION_KEY"];
export const integrationKey =
  /(^|_)(DATABASE_URL(_UNPOOLED)?|GITHUB_CLIENT_SECRET|SESSION_KEY|PGPASSWORD|POSTGRES_(PRISMA_URL|URL(_NON_POOLING|_NO_SSL)?|PASSWORD)|NEON_API_KEY|VERCEL_TOKEN|(?:NEON|VERCEL)_CLIENT_SECRET)$/;
function extraCredentials(sandbox) {
  return Object.keys(env).filter(
    (key) => (sandbox || !runtimeKeys.includes(key)) && integrationKey.test(key) && env[key],
  );
}

export function requireSandbox() {
  if (
    extraCredentials(true).length ||
    env.CULINA_INSTALLATION_ID ||
    env.GITHUB_CLIENT_ID ||
    env.OWNER_GITHUB_ID ||
    env.ALLOW_SYNTHETIC_SEED
  )
    throw Error("Remove persistent settings and integration credentials from the public sandbox");
}

// Vercel exposes the production domain in previews too. Never use it as proof of environment.
export function requireProduction() {
  if (env.VERCEL_ENV === "preview")
    throw Error("The persistent app requires Production. Use apps/demo for a synthetic Preview.");
  if (
    env.VERCEL !== "1" ||
    env.VERCEL_ENV !== "production" ||
    (env.VERCEL_TARGET_ENV !== undefined && env.VERCEL_TARGET_ENV !== "production")
  )
    throw Error("Enable Vercel system variables and deploy the persistent starter to Production");
  if (env.CULINA_DEV_ACCENT !== undefined) throw Error("Remove local overrides from Vercel");
  if (env.MIGRATION_DATABASE_URL || env.OWNER_GITHUB_ID || env.ALLOW_SYNTHETIC_SEED)
    throw Error("Remove operator credentials and seed settings from Vercel");
  return integrationUrl();
}

export function integrationUrl() {
  const extra = extraCredentials(false);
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
