import type { BusinessDashboardSettings } from "@sabersams/culina-dashboard/server";
import type { Installation } from "@sabersams/culina-db/installation";

const env = process.env;
function value(key: string, fallback?: string, max = 120) {
  const result = env[key] ?? fallback ?? "";
  if (
    !result.trim() ||
    result.length > max ||
    [...result].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    throw Error("Missing or invalid configuration: " + key);
  return result.trim();
}
function pattern(key: string, regex: RegExp, fallback?: string) {
  const result = value(key, fallback);
  if (!regex.test(result)) throw Error("Invalid configuration: " + key);
  return result;
}
// Vercel exposes the production domain in previews too. Never use it as proof of environment.
export function requireProduction() {
  if (
    env.VERCEL !== "1" ||
    env.VERCEL_ENV !== "production" ||
    (env.VERCEL_TARGET_ENV !== undefined && env.VERCEL_TARGET_ENV !== "production")
  )
    throw Error("Enable Vercel system variables and deploy the persistent starter to Production");
  if (env.MIGRATION_DATABASE_URL || env.OWNER_GITHUB_ID || env.ALLOW_SYNTHETIC_SEED)
    throw Error("Remove operator credentials and seed settings from Vercel");
}

function hosted() {
  return [
    "VERCEL",
    "VERCEL_ENV",
    "VERCEL_TARGET_ENV",
    "VERCEL_PROJECT_PRODUCTION_URL",
    "VERCEL_URL",
  ].some((key) => env[key] !== undefined);
}

function canonicalOrigin() {
  const vercel = hosted();
  if (vercel) requireProduction();
  const domain = env.VERCEL_PROJECT_PRODUCTION_URL;
  const origin = value("APP_ORIGIN", vercel && domain ? "https://" + domain : undefined, 500);
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw Error("Invalid application origin");
  }
  if (
    url.origin !== origin ||
    (url.protocol !== "https:" &&
      !(
        !vercel &&
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ))
  )
    throw Error("APP_ORIGIN must be canonical HTTPS (HTTP only on loopback)");
  return origin;
}

export function publicConfig() {
  const origin = canonicalOrigin();
  const timeZone = value("BUSINESS_TIME_ZONE", "America/Los_Angeles");
  new Intl.DateTimeFormat("en-US", { timeZone });
  const name = value("BUSINESS_NAME", "Willow Kitchen");
  const category = pattern("RECIPE_CATEGORY", /^[A-Za-z][A-Za-z -]{0,59}$/, "Meals");
  const locationId = pattern("STOCK_LOCATION", /^[a-z][a-z0-9_-]{0,62}$/, "prep");
  const accent = pattern("BUSINESS_ACCENT", /^#[0-9a-f]{6}$/i, "#146452");
  const modules = [
    "overview",
    "inventory",
    "purchasing",
    "recipes",
    "costing",
    "production",
    "catalog",
  ] as const;
  const settings: BusinessDashboardSettings = {
    name,
    enabledModules: modules,
    roles: ["owner", "manager", "employee"],
    theme: { accent },
    timeZone,
    locale: "en-US",
  };
  const plan: Installation = { locationId, schema: "operations", modules };
  return {
    origin,
    timeZone,
    name,
    category,
    locationId,
    accent,
    settings,
    plan,
    description: value("BUSINESS_DESCRIPTION", "Seasonal meals and market favorites.", 300),
    stockName: value("STOCK_NAME", "Prep room"),
    sizes: { 1: "Single", 2: "Pair" },
  };
}
export function databaseUrl(key: "DATABASE_URL" | "MIGRATION_DATABASE_URL") {
  if (hosted()) {
    requireProduction();
    if (key === "MIGRATION_DATABASE_URL") throw Error("Migrations are operator-only");
  }
  const raw = value(key, undefined, 4000);
  const url = new URL(raw);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.username ||
    !url.hostname ||
    !url.password ||
    url.pathname.length < 2 ||
    url.hash
  )
    throw Error("Invalid PostgreSQL connection: " + key);
  // Never disable TLS on a remote connection. pg verifies certificates with verify-full.
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
    url.searchParams.get("sslmode") !== "verify-full"
  )
    throw Error("Remote connections require sslmode=verify-full");
  if (
    url.searchParams.has("options") ||
    url.searchParams.has("sslcert") ||
    url.searchParams.has("sslkey") ||
    url.searchParams.has("sslrootcert")
  )
    throw Error("Unsupported connection parameters");
  return raw;
}
export function authConfig() {
  const origin = publicConfig().origin;
  return {
    clientId: value("GITHUB_CLIENT_ID"),
    clientSecret: value("GITHUB_CLIENT_SECRET"),
    key: Buffer.from(pattern("SESSION_KEY", /^[a-f0-9]{64}$/i), "hex"),
    origin,
    callback: origin + "/auth/callback",
  };
}
export function ownerId() {
  return pattern("OWNER_GITHUB_ID", /^[1-9][0-9]{0,19}$/);
}
export function sampleConfig() {
  return {
    ingredient: value("SAMPLE_INGREDIENT", "Rolled oats"),
    product: value("SAMPLE_PRODUCT", "Oat bites"),
    market: value("SAMPLE_MARKET", "Saturday Market"),
    date: pattern("SAMPLE_DATE", /^\d{4}-\d\d-\d\d$/, "2032-05-01"),
  };
}
