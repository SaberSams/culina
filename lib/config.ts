import type { BusinessDashboardSettings } from "./dashboard/server.ts";
import { storagePlan } from "./configuration.ts";
import { checkNeonLogin } from "./neon.mjs";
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

export function publicConfig(stored: BusinessSettings, exampleOrigin?: string) {
  const origin = exampleOrigin ?? canonicalOrigin();
  const business =
    exampleOrigin !== undefined
      ? parseBusinessSettings(stored)
      : resolveBusinessSettings({ stored });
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
  let raw = linked ?? value(key, undefined, 4000);
  if (key === "DATABASE_URL" && URL.canParse(raw)) {
    const url = new URL(raw);
    checkNeonLogin(url);
    if (
      url.hostname.endsWith(".neon.tech") &&
      url.searchParams.getAll("sslmode").length === 1 &&
      url.searchParams.get("sslmode") === "require"
    ) {
      url.searchParams.set("sslmode", "verify-full");
      raw = url.href;
    }
  }
  endpoint(raw);
  return raw;
}
export function issuer(raw = value("NEON_AUTH_BASE_URL", undefined, 500)) {
  if (!URL.canParse(raw)) throw Error("Invalid Neon Auth URL");
  const url = new URL(raw);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    !url.pathname.endsWith("/auth") ||
    raw !== url.href
  )
    throw Error("Invalid Neon Auth URL");
  return url.href;
}
export function authConfig() {
  const secret = value("NEON_AUTH_COOKIE_SECRET", undefined, 1024);
  if (secret.length < 32) throw Error("Invalid Neon Auth cookie secret");
  return { origin: canonicalOrigin(), baseUrl: issuer(), secret };
}
