const env = process.env;
export function value(key: string, fallback?: string, max = 120) {
  const result = env[key] ?? fallback ?? "";
  if (
    !result.trim() ||
    result.length > max ||
    [...result].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    throw Error("Missing or invalid configuration: " + key);
  return result.trim();
}
export function pattern(key: string, regex: RegExp, fallback?: string) {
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
  if (env.CULINA_DEV_ACCENT !== undefined) throw Error("Remove local overrides from Vercel");
  if (env.MIGRATION_DATABASE_URL || env.OWNER_GITHUB_ID || env.ALLOW_SYNTHETIC_SEED)
    throw Error("Remove operator credentials and seed settings from Vercel");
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

export function canonicalOrigin() {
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

/** A local preview can only change presentation. Never use this value during initialization. */
export function developmentAccent() {
  if (env.CULINA_DEV_ACCENT === undefined) return;
  if (
    hosted() ||
    env.NODE_ENV !== "development" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(new URL(canonicalOrigin()).hostname)
  )
    throw Error("Local accent overrides require development on loopback");
  return pattern("CULINA_DEV_ACCENT", /^#[0-9a-f]{6}$/i);
}

/** The prebuild check must run before any workspace has a dist directory. */
export function legacyPreferences() {
  const timeZone = value("BUSINESS_TIME_ZONE", "America/Los_Angeles", 80);
  try {
    if (!/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(timeZone)) throw Error();
    new Intl.DateTimeFormat("en-US", { timeZone });
  } catch {
    throw Error("Invalid BUSINESS_TIME_ZONE");
  }
  if (env.BUSINESS_CURRENCY !== undefined && env.BUSINESS_CURRENCY !== "USD")
    throw Error("Culina supports USD only");
  return {
    schemaVersion: 0,
    name: value("BUSINESS_NAME", "Food business", 100),
    timeZone,
    category: pattern("RECIPE_CATEGORY", /^[A-Za-z][A-Za-z -]{0,59}$/, "Meals"),
    locationId: pattern("STOCK_LOCATION", /^[a-z][a-z0-9_-]{0,62}$/, "prep"),
    accent: pattern("BUSINESS_ACCENT", /^#[0-9a-f]{6}$/i, "#146452"),
    description: value("BUSINESS_DESCRIPTION", "Menu and upcoming events.", 300),
    stockName: value("STOCK_NAME", "Prep room"),
  } as const;
}
