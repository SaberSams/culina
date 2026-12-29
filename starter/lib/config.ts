import type { BusinessDashboardSettings } from "@sabersams/culina-dashboard/server";
import { storagePlan } from "./configuration.ts";
import {
  parseBusinessSettings,
  upgradeBusinessSettings,
  type BusinessSettings,
} from "./business-settings.ts";
import {
  canonicalOrigin,
  developmentAccent,
  hosted,
  legacyPreferences,
  pattern,
  requireProduction,
  value,
} from "./environment.ts";

/** Bootstrap explicitly. A missing or invalid saved record must never restore defaults. */
export function resolveBusinessSettings(source: "bootstrap" | { stored: unknown }) {
  const settings =
    source === "bootstrap"
      ? upgradeBusinessSettings(legacyPreferences())
      : parseBusinessSettings(source.stored);
  const accent = developmentAccent();
  if (accent === undefined) return settings;
  return parseBusinessSettings({ ...settings, theme: { ...settings.theme, accent } });
}

export function publicConfig(stored: BusinessSettings) {
  const origin = canonicalOrigin();
  const business = resolveBusinessSettings({ stored });
  const { name, category, timeZone, primaryLocationId: locationId, enabledModules } = business;
  const settings: BusinessDashboardSettings = {
    name,
    enabledModules,
    roles: ["owner", "manager", "employee"],
    theme: business.theme,
    timeZone,
    locale: business.locale,
    preferredUnits: business.preferredUnits,
    print: business.print,
    ...(business.logo ? { logo: business.logo } : {}),
  };
  const plan = storagePlan(business);
  return {
    origin,
    timeZone,
    name,
    category,
    locationId,
    accent: business.theme.accent,
    storefrontTheme: {
      ...(business.website.preset ? { preset: business.website.preset } : {}),
      tokens: {
        accent: business.theme.accent,
        ...(business.branding
          ? { paper: business.branding.paper, heading: business.branding.heading }
          : {}),
      },
    },
    publicLogo: business.branding?.logo,
    publicHero: business.branding?.hero,
    settings,
    plan,
    navigation: business.navigation,
    listings: business.website.listings,
    description:
      business.website.published === null
        ? ""
        : (business.website.published?.description ?? business.website.description),
    homepage: business.website.published ?? undefined,
    stockName: business.locations.find((location) => location.id === locationId)!.name,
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
  const origin = canonicalOrigin();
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
