import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  defaultTheme,
  resolvePublicTheme,
  storefrontPresets,
} from "../starter/lib/public-theme.ts";

// Compile the real server component in isolation. Only React and the theme contract belong here.
const bundle = await build({
  entryPoints: ["starter/app/public-shell.tsx"],
  bundle: true,
  write: false,
  format: "esm",
  jsx: "automatic",
  metafile: true,
  external: ["react/jsx-runtime"],
});
const source = bundle.outputFiles[0].text.replaceAll(
  '"react/jsx-runtime"',
  JSON.stringify(import.meta.resolve("react/jsx-runtime")),
);
const { Storefront } = await import(
  "data:text/javascript;base64," + Buffer.from(source).toString("base64")
);
const render = (props) => renderToStaticMarkup(createElement(Storefront, props));
const truck = {
  name: "Willow Kitchen",
  pages: ["home", "menu", "schedule"],
  view: { kind: "home", description: "Lunch by the river" },
  theme: { tokens: { accent: "#146452" } },
};
const bakery = {
  name: "Cedar Bakery",
  pages: ["home"],
  view: { kind: "home", description: "Bread & rolls" },
  theme: {
    tokens: { accent: "#803456", paper: "white", heading: "serif" },
    slots: { hero: "centered", listings: "stack" },
  },
};
const presets = Object.keys(storefrontPresets).filter((id) => id !== "classic");

test("public profiles and fallback render deterministically without installation services", () => {
  assert.deepEqual(Object.keys(bundle.metafile.inputs).sort(), [
    "starter/app/public-shell.tsx",
    "starter/lib/public-theme.ts",
  ]);
  const a = render(truck);
  const b = render(bakery);
  assert.match(a, /data-hero="classic"/);
  assert.match(a, /href="\/menu"/);
  assert.match(b, /data-hero="centered"/);
  assert.match(b, /data-paper="white" data-heading="serif"/);
  assert.match(b, /--store-accent:#803456/);
  assert.match(b, /Bread &amp; rolls/);
  assert.doesNotMatch(b, /Willow|href="\/(menu|schedule)"|#146452/);
  assert.equal(render(truck), a);
  assert.equal(render({ ...truck, theme: undefined }), a);
  assert.equal(render(bakery), b);
});

test("invalid tokens and slot names cannot inject CSS, select code or change defaults", () => {
  const getter = Object.defineProperty({}, "hero", { enumerable: true, get: assert.fail });
  for (const theme of [
    null,
    [],
    { tokens: null },
    { preset: "private", slots: { listings: "stack" } },
    { preset: "bakery", tokens: { paper: "url(private)" } },
    Object.defineProperty({}, "preset", { enumerable: true, get: assert.fail }),
    { slots: getter },
    { tokens: { heading: "url(private)" } },
    { tokens: { accent: "#fff" } },
    { tokens: { accent: "#ffffff;background:url(private)" } },
    { slots: { hero: "constructor" } },
    { slots: { hero: "../private" } },
    { slots: { listings: () => assert.fail() } },
    { slots: { hero: "centered", extra: "private" } },
    { tokens: { paper: "black" } },
    { tokens: { accent: "#123456" }, role: "owner" },
    Object.create({ slots: { hero: "centered" } }),
  ]) {
    assert.equal(resolvePublicTheme(theme), defaultTheme);
    assert.equal(render({ ...truck, theme }), render(truck));
  }
  assert.equal(resolvePublicTheme({ tokens: { accent: "#ABCdef" } }).tokens.accent, "#abcdef");
  assert.ok(Object.isFrozen(defaultTheme.tokens) && Object.isFrozen(defaultTheme.slots));
});

test("only reviewed listing fields appear in both layouts and empty states", () => {
  const privateData = {
    actor: "private-marker",
    recipeId: "private-marker",
    approval: { digest: "private-marker" },
    photo: "private-marker",
    role: "private-marker",
  };
  const product = {
    ...privateData,
    id: "item",
    name: "<script>roll</script>",
    description: "Warm",
    category: "Bread",
    variants: [
      { id: "pair", label: "Pair", priceCents: 425, available: false },
      { id: "single", label: "Single", priceCents: null, available: true },
    ],
    statements: [{ kind: "ingredients", text: "Contains wheat" }],
  };
  const market = {
    ...privateData,
    name: "Cedar Fair",
    date: "2032-05-01",
    start: "08:00",
    end: "12:00",
    address: "1 Market Way",
  };
  for (const profile of [
    truck,
    { ...bakery, pages: truck.pages },
    ...presets.map((preset) => ({ ...truck, theme: { preset } })),
  ]) {
    const shell = { ...profile, ...privateData };
    const menu = render({ ...shell, view: { kind: "menu", products: [product] } });
    const schedule = render({
      ...shell,
      view: { kind: "schedule", markets: [market], timeZone: "UTC" },
    });
    assert.match(menu, /\$4\.25 · Sold out/);
    assert.match(menu, /Ask for price/);
    assert.match(menu, /Contains wheat/);
    assert.match(schedule, /Cedar Fair/);
    assert.match(schedule, /08:00 – 12:00/);
    assert.match(schedule, /1 Market Way/);
    for (const page of [menu, schedule]) {
      const { preset, slots } = resolvePublicTheme(profile.theme);
      assert.ok(page.includes('data-layout="' + slots.listings + '"'));
      assert.ok(page.includes('data-preset="' + preset + '"'));
      assert.doesNotMatch(page, /private-marker|<script>/);
    }
    assert.match(render({ ...shell, view: { kind: "menu", products: [] } }), /available soon/);
    assert.match(
      render({ ...shell, view: { kind: "schedule", timeZone: "UTC", markets: [] } }),
      /Check back/,
    );
  }
});

test("every preset renders minimal and full homepages with long names and optional images", () => {
  const name = "W".repeat(100);
  const logo = { id: "ae81a45a-46ea-4187-9ee7-c3aa1638c194", alt: "Golden sheaf" };
  const hero = { id: "4a5faac6-630b-4a70-8035-0c8ad354edd9", alt: "Morning bread" };
  const content = {
    headline: "Bread & breakfast",
    description: "Daily specials",
    timeZone: "UTC",
    contact: { email: "hello@example.test", phone: "+15555550111", address: "10 River Road" },
    locations: ["Harbor", "Fairgrounds"],
    hours: [{ day: 1, opens: "08:00", closes: "12:00" }],
    social: { instagram: "https://instagram.com/example" },
  };
  for (const preset of presets) {
    const theme = { preset, tokens: bakery.theme.tokens };
    const minimal = render({ ...truck, name, pages: ["home"], theme: { preset } });
    assert.ok(minimal.includes("<h1>" + name + "</h1>"));
    assert.doesNotMatch(minimal, /<img|store-feature|store-visit|href="\/(menu|schedule)"/);
    for (const images of [false, true]) {
      const html = render({
        ...truck,
        name,
        theme,
        logo: images ? logo : undefined,
        view: { ...truck.view, content, hero: images ? hero : undefined },
      });
      for (const value of [
        name,
        'data-preset="' + preset + '"',
        'data-hero="' + storefrontPresets[preset].slots.hero + '"',
        'data-paper="white" data-heading="serif"',
        "--store-accent:#803456",
        "Bread &amp; breakfast",
        "Daily specials",
        "Harbor",
        "Fairgrounds",
        "08:00–12:00",
        "10 River Road",
        "hello@example.test",
        "Instagram",
      ])
        assert.ok(html.includes(value), preset + " " + value);
      assert.equal(html.match(/<h1>/g)?.length, 1);
      assert.equal((html.match(/<img /g) ?? []).length, images ? 2 : 0);
      for (const image of [logo, hero])
        assert.equal(html.includes('alt="' + image.alt + '"'), images);
    }
  }
});

test("logo and homepage image render with escaped alternatives and fixed local paths", () => {
  const logo = { id: "ae81a45a-46ea-4187-9ee7-c3aa1638c194", alt: "Loaves & rolls" };
  const hero = { id: "4a5faac6-630b-4a70-8035-0c8ad354edd9", alt: "<Fresh> bread" };
  const html = render({ ...truck, logo, view: { ...truck.view, hero } });
  assert.ok(html.includes('src="/brand/' + logo.id + '"'));
  assert.ok(html.includes('src="/brand/' + hero.id + '"'));
  assert.match(html, /alt="Loaves &amp; rolls"/);
  assert.match(html, /alt="&lt;Fresh&gt; bread"/);
  assert.throws(() => render({ ...truck, logo: { ...logo, id: "//example.test" } }), /identifier/);
});

test("homepage shows escaped public details and weekly local times without clock-dependent conversion", () => {
  const content = {
    headline: "Morning <rolls>",
    description: "Fresh & local",
    timeZone: "America/Los_Angeles",
    contact: { phone: "+1 (555) 555-0100", email: "shop@example.test" },
    locations: ["Waterfront"],
    social: { instagram: "https://instagram.com/fictionalmill" },
    hours: [{ day: 7, opens: "01:00", closes: "04:00" }],
  };
  const page = () => render({ ...truck, view: { ...truck.view, content } });
  const html = page();
  assert.match(html, /Morning &lt;rolls&gt;/);
  assert.match(html, /Fresh &amp; local/);
  assert.match(html, /href="tel:\+15555550100"/);
  assert.match(html, /href="https:\/\/www.instagram.com\/fictionalmill"/);
  assert.match(html, /Sunday.*01:00–04:00/);
  assert.match(html, /America\/Los_Angeles/);
  assert.doesNotMatch(html, /Lunch by the river/);
  assert.equal(page(), html);
  assert.throws(
    () =>
      render({
        ...truck,
        view: {
          ...truck.view,
          content: { ...content, social: { instagram: "javascript:alert(1)" } },
        },
      }),
    /Invalid social/,
  );
});

test("header and both heroes follow the same destinations, keyboard order and preview boundary", () => {
  const links = (html) => [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
  for (const profile of [truck, bakery]) {
    const input = { ...profile, pages: ["home", "schedule", "menu"] };
    const home = render(input);
    assert.deepEqual(links(home), [
      "#store-content",
      "/",
      "/schedule",
      "/menu",
      "/admin",
      "/schedule",
      "/menu",
    ]);
    assert.match(home, /href="\/schedule" class="store-button"/);
    assert.deepEqual(links(render({ ...input, pages: ["home", "schedule"] })), [
      "#store-content",
      "/",
      "/schedule",
      "/admin",
      "/schedule",
    ]);
    assert.deepEqual(links(render({ ...input, pages: ["home"] })), [
      "#store-content",
      "/",
      "/admin",
    ]);
    const preview = "/admin/settings/pages?preview=";
    assert.deepEqual(links(render({ ...input, pagePreview: true })), [
      "#store-content",
      preview + "home",
      preview + "schedule",
      preview + "menu",
      "/admin",
      preview + "schedule",
      preview + "menu",
    ]);
    const menu = render({ ...input, view: { kind: "menu", products: [] } });
    assert.match(menu, /href="\/menu" aria-current="page"/);
    assert.equal(menu.match(/aria-current=/g).length, 1);
  }
});

test("all storefronts provide a keyboard bypass to one main landmark, including fallback", () => {
  for (const preset of [...Object.keys(storefrontPresets), "unknown"]) {
    for (const view of [
      truck.view,
      { kind: "menu", products: [] },
      { kind: "schedule", markets: [], timeZone: "UTC" },
    ]) {
      const html = render({ ...truck, theme: { preset }, view });
      assert.match(html, /<a class="store-skip" href="#store-content">Skip to content<\/a><header/);
      assert.match(html, /<\/header><main id="store-content" tabindex="-1">/);
      assert.equal(html.match(/<main\b/g)?.length, 1);
      assert.equal(html.match(/<h1\b/g)?.length, 1);
    }
  }
});
