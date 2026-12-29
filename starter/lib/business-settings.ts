import {
  socialProfile,
  assetPath,
  isStorefrontPreset,
  type StorefrontPreset,
  type Branding,
} from "./public-theme.ts";
import {
  configurePresentation,
  type DashboardModule,
  type DashboardPresentation,
} from "@sabersams/culina-admin";
import { enabledModules, moduleIds as modules } from "@sabersams/culina-admin/registry";
export { modules };

const businessTypes = [
  "bakery",
  "cafe",
  "food-truck",
  "market-vendor",
  "restaurant",
  "other",
] as const;
const pages = ["home", "menu", "schedule"] as const;
export type PublicPage = (typeof pages)[number];
export type ListingOptions = Readonly<{
  menuOrder: "recent" | "name" | "category";
  marketDates: "all" | "next";
}>;
export type PageDraft = ListingOptions & { readonly navigation: readonly PublicPage[] };
export const defaultListings: ListingOptions = Object.freeze({
  menuOrder: "recent",
  marketDates: "all",
});
type Location = Readonly<{ id: string; name: string }>;
type Hours = Readonly<{ day: number; opens: string; closes: string }>;
type Contact = Readonly<{ email?: string; phone?: string; address?: string }>;

/** Portable data only. Identity providers, permissions and deployment options live on the server. */
export type BusinessSettings = DashboardPresentation &
  Readonly<{
    schemaVersion: 1;
    branding?: Branding;
    name: string;
    businessType: (typeof businessTypes)[number];
    currency: "USD";
    category: string;
    primaryLocationId: string;
    locations: readonly Location[];
    hours: readonly Hours[];
    contact: Contact;
    theme: Readonly<{ accent: string; sidebar: string }>;
    website: Readonly<{
      description: string;
      preset?: StorefrontPreset;
      draft?: WebsiteContent;
      published?: WebsiteContent | null;
      listings?: ListingOptions;
      pagesDraft?: PageDraft;
    }>;
    navigation: readonly PublicPage[];
    enabledModules: readonly DashboardModule[];
  }>;

function settingsVersion(input: unknown): number {
  const version = Object.getOwnPropertyDescriptor(input ?? {}, "schemaVersion")?.value;
  if (!Number.isSafeInteger(version) || version < 0 || version > upgrades.length)
    throw Error("Unsupported business settings version");
  return version;
}

function record(input: unknown, keys: readonly string[]): Record<string, unknown> {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(input))
  )
    throw Error("Expected a plain settings object");
  for (const key of Reflect.ownKeys(input)) {
    const field = Object.getOwnPropertyDescriptor(input, key);
    if (typeof key !== "string" || !keys.includes(key) || !field?.enumerable || !("value" in field))
      throw Error("Unknown or invalid business setting");
    if (field.value === undefined) throw Error("Missing business setting");
  }
  return input as Record<string, unknown>;
}

function text(value: unknown, max: number, pattern?: RegExp) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    [...value].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ||
    (pattern && !pattern.test(value.trim()))
  )
    throw Error("Invalid business settings text");
  return value.trim();
}

function choice<T extends string>(value: unknown, allowed: readonly T[]): T {
  const selected = allowed.find((option) => value === option);
  if (!selected) throw Error("Unsupported business setting");
  return selected;
}

function list<T>(input: unknown, max: number, parse: (item: unknown) => T): readonly T[] {
  if (
    !Array.isArray(input) ||
    input.length > max ||
    Reflect.ownKeys(input).length !== input.length + 1
  )
    throw Error("Invalid business settings list");
  const values: T[] = [];
  for (let index = 0; index < input.length; index++) {
    const entry = Object.getOwnPropertyDescriptor(input, index);
    if (!entry?.enumerable || !("value" in entry)) throw Error("Invalid business settings entry");
    values.push(parse(entry.value));
  }
  return Object.freeze(values);
}

function selection<T extends string>(input: unknown, allowed: readonly T[], required: T) {
  const values = list(input, allowed.length, (item) => choice(item, allowed));
  if (!values.includes(required) || new Set(values).size !== values.length)
    throw Error("Missing required selection or duplicate entry");
  return values;
}

function listingOptions(input: unknown): ListingOptions {
  const { menuOrder, marketDates } = record(input, ["menuOrder", "marketDates"]);
  return Object.freeze({
    menuOrder: choice(menuOrder, ["recent", "name", "category"] as const),
    marketDates: choice(marketDates, ["all", "next"] as const),
  });
}

function pageDraft(input: unknown): PageDraft {
  const { navigation, menuOrder, marketDates } = record(input, [
    "navigation",
    "menuOrder",
    "marketDates",
  ]);
  return Object.freeze({
    navigation: selection(navigation, pages, "home"),
    ...listingOptions({ menuOrder, marketDates }),
  });
}

function contactDetails(input: unknown = {}): Contact {
  const { email, phone, address } = record(input, ["email", "phone", "address"]);
  return Object.freeze({
    ...(email === undefined ? {} : { email: text(email, 254, /^[^\s@]+@[^\s@]+\.[^\s@]+$/) }),
    ...(phone === undefined ? {} : { phone: text(phone, 32, /^\+?[\d ().-]*\d[\d ().-]*$/) }),
    ...(address === undefined ? {} : { address: text(address, 300) }),
  });
}

// ISO weekdays in local wall time. Split overnight service at midnight.
function operatingHours(input: unknown = []) {
  const hours = list(input, 84, (item) => {
    const { day, opens, closes } = record(item, ["day", "opens", "closes"]);
    if (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > 7)
      throw Error("Invalid weekday");
    const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    const start = text(opens, 5, clock);
    const end = closes === "24:00" ? closes : text(closes, 5, clock);
    if (start >= end) throw Error("Invalid opening interval");
    return Object.freeze({ day, opens: start, closes: end });
  });
  for (const a of hours) {
    if (hours.some((b) => a !== b && a.day === b.day && b.opens < a.closes && a.opens < b.closes))
      throw Error("Overlapping opening hours");
  }
  return hours;
}

const slug = /^[a-z][a-z0-9_-]{0,62}$/;
const color = /^#[0-9a-f]{6}$/i;

/** A stored record is authoritative. Only optional preferences receive defaults. */
export function parseBusinessSettings(input: unknown): BusinessSettings {
  if (settingsVersion(input) !== 1) throw Error("Business settings version requires an upgrade");
  const data = record(input, [
    "schemaVersion",
    "name",
    "businessType",
    "branding",
    "currency",
    "category",
    "primaryLocationId",
    "locations",
    "hours",
    "contact",
    "theme",
    "website",
    "navigation",
    "enabledModules",
    "logo",
    "locale",
    "timeZone",
    "preferredUnits",
    "print",
  ]);
  if (data.currency !== "USD") throw Error("Culina supports USD only");
  if (typeof data.timeZone !== "string") throw Error("Missing business time zone");
  const { businessType = "other", theme = {}, navigation = pages } = data;
  const { accent = "#146452", sidebar = "#173730" } = record(theme, ["accent", "sidebar"]);
  const { description, preset, draft, published, listings, pagesDraft } = record(data.website, [
    "description",
    "preset",
    "draft",
    "published",
    "listings",
    "pagesDraft",
  ]);
  if (preset !== undefined && !isStorefrontPreset(preset))
    throw Error("Unsupported storefront preset");
  const primaryLocationId = text(data.primaryLocationId, 63, slug);
  const locations = list(data.locations, 100, (item) => {
    const { id, name } = record(item, ["id", "name"]);
    return Object.freeze({ id: text(id, 63, slug), name: text(name, 120) });
  });
  const ids = new Set(locations.map(({ id }) => id));
  if (!ids.has(primaryLocationId) || ids.size !== locations.length)
    throw Error("Missing primary or duplicate stock location");
  if (data.print !== undefined) record(data.print, ["cardSize"]);
  const presentation = configurePresentation({
    logo: data.logo,
    locale: data.locale,
    timeZone: data.timeZone,
    preferredUnits: data.preferredUnits,
    print: data.print,
  });
  return Object.freeze<BusinessSettings>({
    ...presentation,
    ...(data.branding === undefined ? {} : { branding: parseBranding(data.branding) }),
    schemaVersion: 1,
    name: text(data.name, 100),
    businessType: choice(businessType, businessTypes),
    currency: "USD",
    category: text(data.category, 60, /^[A-Za-z][A-Za-z -]*$/),
    primaryLocationId,
    locations,
    hours: operatingHours(data.hours),
    contact: contactDetails(data.contact),
    theme: Object.freeze({ accent: text(accent, 7, color), sidebar: text(sidebar, 7, color) }),
    website: Object.freeze({
      description: text(description, 300),
      ...(preset === undefined ? {} : { preset }),
      ...(listings === undefined ? {} : { listings: listingOptions(listings) }),
      ...(pagesDraft === undefined ? {} : { pagesDraft: pageDraft(pagesDraft) }),
      ...(draft === undefined ? {} : { draft: websiteContent(draft) }),
      ...(published === undefined
        ? {}
        : { published: published === null ? null : websiteContent(published) }),
    }),
    navigation: selection(navigation, pages, "home"),
    enabledModules: enabledModules(data.enabledModules),
  });
}

/** A preview and its confirmation must produce the same settings, including a Classic reset. */
export function applyStorefrontPreset(settings: BusinessSettings, preset: StorefrontPreset) {
  const website = { ...settings.website };
  if (preset === "classic") delete website.preset;
  else website.preset = preset;
  return parseBusinessSettings({ ...settings, website });
}

// Version zero describes only the legacy environment preferences, never process.env itself.
function upgradeZero(input: unknown) {
  const data = record(input, [
    "schemaVersion",
    "name",
    "timeZone",
    "category",
    "locationId",
    "stockName",
    "accent",
    "description",
  ]);
  return {
    schemaVersion: 1,
    name: data.name,
    timeZone: data.timeZone,
    currency: "USD",
    category: data.category,
    primaryLocationId: data.locationId,
    locations: [{ id: data.locationId, name: data.stockName }],
    theme: { accent: data.accent },
    website: { description: data.description },
    enabledModules: modules,
  };
}

// Index n converts schema n to n + 1. Never skip intermediate conversions.
const upgrades = [upgradeZero] as const;

/** Explicit import or operator upgrade only. Normal reads call parseBusinessSettings. */
export function upgradeBusinessSettings(input: unknown): BusinessSettings {
  for (const step of upgrades.slice(settingsVersion(input))) input = step(input);
  return parseBusinessSettings(input);
}

function parseBranding(input: unknown): Branding {
  const { paper, heading, logo, hero } = record(input, ["paper", "heading", "logo", "hero"]);
  function image(value: unknown) {
    const { id, alt } = record(value, ["id", "alt"]);
    const key = text(id, 36);
    assetPath(key);
    const description = text(alt, 160);
    if (
      !/[\p{L}\p{N}]/u.test(description) ||
      /^(image|logo|photo|picture|untitled|.*\.(png|jpe?g|webp))$/i.test(description)
    )
      throw Error("Describe the image");
    return Object.freeze({ id: key, alt: description });
  }
  return Object.freeze({
    paper: choice(paper, ["cream", "white"] as const),
    heading: choice(heading, ["system", "serif"] as const),
    ...(logo === undefined ? {} : { logo: image(logo) }),
    ...(hero === undefined ? {} : { hero: image(hero) }),
  });
}

export type WebsiteContent = Readonly<{
  headline: string;
  description: string;
  timeZone: string;
  contact: Contact;
  locations: readonly string[];
  hours: readonly Hours[];
  social: Readonly<{ instagram?: string; facebook?: string }>;
}>;

export function websiteContent(input: unknown): WebsiteContent {
  const data = record(input, [
    "headline",
    "description",
    "contact",
    "locations",
    "hours",
    "social",
    "timeZone",
  ]);
  if (typeof data.timeZone !== "string") throw Error("Missing time zone");
  const { timeZone } = configurePresentation({ timeZone: data.timeZone });
  const { instagram, facebook } = record(data.social, ["instagram", "facebook"]);
  const locations = list(data.locations, 12, (v) => text(v, 200));
  if (new Set(locations).size !== locations.length) throw Error("Duplicate location");
  return Object.freeze({
    headline: text(data.headline, 100),
    description: text(data.description, 300),
    timeZone,
    contact: contactDetails(data.contact),
    locations,
    hours: operatingHours(data.hours),
    social: Object.freeze({
      ...(instagram === undefined
        ? {}
        : { instagram: socialProfile(text(instagram, 160), "instagram") }),
      ...(facebook === undefined
        ? {}
        : { facebook: socialProfile(text(facebook, 160), "facebook") }),
    }),
  });
}
