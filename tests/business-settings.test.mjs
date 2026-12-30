import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import {
  applyStorefrontPreset,
  parseBusinessSettings,
  upgradeBusinessSettings,
} from "../starter/lib/business-settings.ts";
import {
  storefrontPresets,
  resolvePublicTheme,
  defaultTheme,
} from "../starter/lib/public-theme.ts";

const legacy = {
  schemaVersion: 0,
  name: "Fictional Pantry",
  description: "Market days",
  timeZone: "Asia/Manila",
  accent: "#123abc",
  category: "Snacks",
  locationId: "cook-2",
  stockName: "Prep area",
};
const required = {
  schemaVersion: 1,
  name: legacy.name,
  timeZone: legacy.timeZone,
  currency: "USD",
  category: legacy.category,
  primaryLocationId: legacy.locationId,
  locations: [{ id: legacy.locationId, name: legacy.stockName }],
  enabledModules: ["overview"],
  website: { description: legacy.description },
};

test("defaults are stable, immutable and independent of the input", () => {
  const input = structuredClone(required);
  const settings = parseBusinessSettings(input);
  input.locations[0].name = "Changed";
  input.enabledModules.push("inventory");
  assert.deepEqual(settings, {
    ...required,
    businessType: "other",
    locale: "en-US",
    preferredUnits: "metric",
    print: { cardSize: "3x5" },
    hours: [],
    contact: {},
    theme: { accent: "#146452", sidebar: "#173730" },
    navigation: ["home", "menu", "schedule"],
  });
  assert.throws(() => settings.navigation.push("home"), TypeError);
  assert.throws(() => (settings.locations[0].name = "Other"), TypeError);
  assert.deepEqual(parseBusinessSettings(JSON.parse(JSON.stringify(settings))), settings);
});

test("version zero imports only legacy preferences and upgrades exactly once", () => {
  const snapshot = structuredClone(legacy);
  const converted = upgradeBusinessSettings(snapshot);
  assert.deepEqual(snapshot, legacy);
  assert.throws(() => parseBusinessSettings(legacy), /version/);
  assert.deepEqual(upgradeBusinessSettings(converted), converted);
  assert.equal(converted.theme.accent, legacy.accent);
  assert.equal(converted.currency, "USD");
  assert.deepEqual(converted.locations, required.locations);
  assert.equal(converted.primaryLocationId, legacy.locationId);
  assert.equal(converted.timeZone, legacy.timeZone);
  assert.equal(converted.website.description, legacy.description);
  assert.equal(converted.enabledModules.length, 7);
  assert.throws(() => upgradeBusinessSettings({ ...legacy, roles: ["owner"] }));
  for (const key of Object.keys(legacy)) {
    const copy = { ...legacy };
    delete copy[key];
    assert.throws(() => upgradeBusinessSettings(copy));
  }
});

test("storefront selection is optional, separate from business type and safe across upgrades", () => {
  const original = parseBusinessSettings({ ...required, businessType: "bakery" });
  assert.deepEqual(original.website, required.website);
  assert.deepEqual(resolvePublicTheme({}), defaultTheme);
  const expected = {
    classic: ["classic", "grid"],
    "food-truck": ["classic", "grid"],
    bakery: ["centered", "grid"],
    restaurant: ["centered", "stack"],
    cafe: ["classic", "stack"],
    "market-vendor": ["classic", "grid"],
  };
  assert.ok(Object.isFrozen(storefrontPresets));
  assert.deepEqual(Object.keys(storefrontPresets).sort(), Object.keys(expected).sort());
  const selected = (preset) => ({ ...original, website: { ...original.website, preset } });
  for (const [preset, [hero, listings]] of Object.entries(expected)) {
    const settings = selected(preset);
    const applied = applyStorefrontPreset(original, preset);
    assert.deepEqual(applied, preset === "classic" ? original : settings);
    assert.deepEqual(applyStorefrontPreset(applied, "classic"), original);
    assert.deepEqual(upgradeBusinessSettings(JSON.parse(JSON.stringify(settings))), settings);
    assert.ok(Object.isFrozen(storefrontPresets[preset].slots));
    const theme = resolvePublicTheme({ preset, tokens: { accent: "#aB1234", paper: "white" } });
    assert.equal(theme.preset, preset);
    assert.deepEqual(theme.slots, { hero, listings });
    assert.deepEqual(theme.tokens, { ...defaultTheme.tokens, accent: "#ab1234", paper: "white" });
  }
  assert.deepEqual(resolvePublicTheme({ preset: "restaurant", slots: { hero: "classic" } }).slots, {
    hero: "classic",
    listings: "stack",
  });
  for (const preset of ["", "Bakery", "constructor", "__proto__", "../cafe", null, ["cafe"], {}]) {
    assert.throws(() => parseBusinessSettings(selected(preset)), /preset/);
    assert.equal(resolvePublicTheme({ preset, tokens: { accent: "#bb1234" } }), defaultTheme);
  }
});

test("missing and future records cannot reset a configured business", () => {
  for (const key of Object.keys(required)) {
    const copy = { ...required };
    delete copy[key];
    assert.throws(() => parseBusinessSettings(copy));
  }
  for (const input of [null, undefined, [], true, {}, "bootstrap", Object.create(required)])
    assert.throws(() => parseBusinessSettings(input));
  for (const schemaVersion of [2, -1, "1", null, 1.1])
    assert.throws(() => upgradeBusinessSettings({ ...required, schemaVersion }), /version/);
});

test("reject unsupported financial rules, invalid presentation and inconsistent locations", () => {
  for (const changes of [
    { currency: "EUR" },
    { currency: "usd" },
    { currency: null },
    { exchangeRate: 1 },
    { minorUnits: 0 },
    { preferredUnits: "pounds" },
    { name: "x".repeat(101) },
    { category: "?" },
    { businessType: "unknown" },
    { locale: "xx-XX" },
    { timeZone: "Pacific" },
    { timeZone: "Area/Unknown" },
    { timeZone: "+02:00" },
    { theme: { accent: "red" } },
    { theme: { sidebar: "url(x)" } },
    { print: { cardSize: "5x7" } },
    { logo: "//outside.example/a.png" },
    { website: { description: " " } },
    { contact: { email: "no-at-sign" } },
    { contact: { phone: "abc" } },
    { contact: { address: "line\nbreak" } },
    { primaryLocationId: "other" },
    { locations: [] },
    { locations: [...required.locations, ...required.locations] },
    { locations: [{ id: "../other", name: "Other" }] },
    { enabledModules: ["recipes"] },
    { enabledModules: ["overview", "unknown"] },
    { enabledModules: ["overview", "overview"] },
    { navigation: ["home", "home"] },
    { navigation: ["home", "https://outside.example"] },
    { navigation: ["schedule"] },
  ])
    assert.throws(
      () => parseBusinessSettings({ ...required, ...changes }),
      JSON.stringify(changes),
    );
});

test("profile round-trips local split shifts, public contact details and appearance", () => {
  const first = { day: 7, opens: "09:00", closes: "12:00" };
  const second = { day: 7, opens: "12:00", closes: "24:00" };
  const profile = parseBusinessSettings({
    ...required,
    businessType: "food-truck",
    hours: [first, second],
    contact: { email: "shop@example.test", phone: "+1 (555) 010-0000", address: "Market St" },
    locations: [...required.locations, { id: "stall", name: "Market stall" }],
    preferredUnits: "us-customary",
    locale: "en-gb",
    timeZone: "UTC",
    print: { cardSize: "4x6" },
    logo: "/local/mark.svg",
    navigation: ["home", "schedule"],
  });
  assert.equal(profile.locale, "en-GB");
  assert.deepEqual(parseBusinessSettings(JSON.parse(JSON.stringify(profile))), profile);
  for (const change of [
    { opens: "9:00" },
    { day: 0 },
    { day: 7.5 },
    { day: 8 },
    { opens: "11:59" },
    { closes: "24:01" },
    { closes: "12:00" },
    { closes: "01:00" },
  ])
    assert.throws(() =>
      parseBusinessSettings({ ...required, hours: [first, { ...second, ...change }] }),
    );
});

test("server and unknown keys fail without exposing their values", () => {
  const marker = "synthetic-private-marker";
  for (const changes of [
    { DATABASE_URL: marker },
    { origin: marker },
    { roles: [marker] },
    { basePath: marker },
    { timeZone: marker },
    { theme: { css: marker } },
    { website: { description: "Shop", html: marker } },
    { contact: { session: marker } },
    { locations: [{ ...required.locations[0], database: marker }] },
    { print: { script: marker } },
    JSON.parse('{"__proto__":{"roles":["owner"]}}'),
  ])
    assert.throws(
      () => parseBusinessSettings({ ...required, ...changes }),
      (error) => !error.message.includes(marker),
    );
  const sparse = Array(2);
  sparse[1] = "overview";
  assert.throws(() => parseBusinessSettings({ ...required, enabledModules: sparse }));
  const tricky = Object.defineProperty({ ...required }, "name", {
    get() {
      throw Error("Settings must never execute a getter");
    },
  });
  assert.throws(() => parseBusinessSettings(tricky), /invalid business setting/);
});

// Run each installation with an isolated environment and no external database.
function resolve(env, source, ok = true) {
  const script = `
    import { publicConfig, resolveBusinessSettings } from "./starter/lib/config.ts";
    const input = JSON.parse(process.argv[1]);
    const data = input === "host" ? publicConfig(resolveBusinessSettings("bootstrap")) : resolveBusinessSettings(input);
    console.log(JSON.stringify(data));
  `;
  const args = [
    "--experimental-strip-types",
    "--input-type=module",
    "-e",
    script,
    JSON.stringify(source),
  ];
  const result = spawnSync(process.execPath, args, { env, encoding: "utf8" });
  assert.ifError(result.error);
  assert.doesNotMatch(result.stdout + result.stderr, /private-fixture/);
  assert.equal(result.status, ok ? 0 : 1, result.stderr);
  if (ok) return JSON.parse(result.stdout);
}

test("bootstrap projects only business preferences and preserves dashboard and stock defaults", () => {
  const env = {
    APP_ORIGIN: "http://localhost:3000",
    GITHUB_CLIENT_SECRET: "private-fixture",
    SESSION_KEY: "private-fixture",
    DATABASE_URL: "private-fixture",
    MIGRATION_DATABASE_URL: "private-fixture",
    OWNER_GITHUB_ID: "private-fixture",
  };
  const defaults = resolve(env, "bootstrap");
  assert.equal(defaults.name, "Food business");
  assert.equal(defaults.timeZone, "America/Los_Angeles");
  assert.equal(defaults.primaryLocationId, "prep");
  assert.equal(defaults.website.description, "Menu and upcoming events.");
  assert.ok(!("origin" in defaults));
  const host = resolve({ ...env, STOCK_LOCATION: "other", BUSINESS_NAME: "Example" }, "host");
  assert.equal(host.settings.name, "Example");
  assert.equal(host.plan.locationId, "other");
  assert.deepEqual(host.plan.modules, defaults.enabledModules);
  assert.deepEqual(host.settings.enabledModules, host.plan.modules);
  assert.deepEqual(host.settings.roles, ["owner", "manager", "employee"]);
  assert.ok(!("locations" in host.settings));
  resolve({ ...env, BUSINESS_CURRENCY: "CAD" }, "bootstrap", false);
});

test("saved settings win, with only a validated loopback development accent applied last", () => {
  const source = { stored: required };
  const env = {
    NODE_ENV: "development",
    APP_ORIGIN: "http://localhost:3000",
    BUSINESS_NAME: "Ignored",
    BUSINESS_ACCENT: "invalid legacy input",
    STOCK_LOCATION: "different",
  };
  const saved = parseBusinessSettings(required);
  assert.deepEqual(resolve(env, source), saved);
  const local = { ...env, CULINA_DEV_ACCENT: "#fedcba" };
  assert.deepEqual(resolve(local, source), {
    ...saved,
    theme: { ...saved.theme, accent: "#fedcba" },
  });
  for (const changes of [
    { NODE_ENV: "production" },
    { APP_ORIGIN: "https://shop.example" },
    { CULINA_DEV_ACCENT: "private-fixture" },
    { VERCEL: "1", VERCEL_ENV: "production" },
    { VERCEL_ENV: "preview" },
  ])
    resolve({ ...local, ...changes }, source, false);
  for (const stored of [
    null,
    legacy,
    { ...required, schemaVersion: 2 },
    { ...required, currency: "EUR" },
  ])
    resolve({}, { stored }, false);
});

test("public branding accepts only fixed choices and local image references", () => {
  const branding = {
    heading: "serif",
    paper: "white",
    logo: { id: "ae81a45a-46ea-4187-9ee7-c3aa1638c194", alt: "Red poppy above a wheat stalk" },
  };
  assert.deepEqual(parseBusinessSettings({ ...required, branding }).branding, branding);
  for (const patch of [
    { heading: "url(x)" },
    { paper: "red" },
    { css: "body{}" },
    { logo: { ...branding.logo, id: "/admin/recipes/photo" } },
    { hero: { ...branding.logo, alt: "   " } },
  ]) {
    assert.throws(() =>
      parseBusinessSettings({ ...required, branding: { ...branding, ...patch } }),
    );
  }
});
