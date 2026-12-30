import type { BusinessDashboardSettings } from "@sabersams/culina-dashboard/server";
import { storagePlan } from "./configuration.ts";
import { integrationUrl } from "./deployment.mjs";
import { endpoint, installationId } from "./installation.ts";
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
  oauthEndpoints,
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
  const vercel = hosted();
  if (vercel && key === "MIGRATION_DATABASE_URL") throw Error("Migrations are operator-only");
  const linked = vercel
    ? requireProduction()
    : key === "DATABASE_URL" &&
        (process.env.DATABASE_URL_UNPOOLED || process.env.CULINA_NEON_PREFIX)
      ? integrationUrl()
      : undefined;
  if (linked) installationId();
  const raw = linked ?? value(key, undefined, 4000);
  endpoint(raw);
  return raw;
}
export function authConfig() {
  return {
    ...oauthEndpoints(),
    clientId: value("GITHUB_CLIENT_ID"),
    clientSecret: value("GITHUB_CLIENT_SECRET"),
    key: Buffer.from(pattern("SESSION_KEY", /^[a-f0-9]{64}$/i), "hex"),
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
