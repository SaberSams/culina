import assert from "node:assert/strict";
import test from "node:test";
import { evidence, review, storefront } from "@sabersams/culina-catalog/listings";
import { parseBusinessSettings } from "../starter/lib/business-settings.ts";
import {
  applyPageDraft,
  arrangeListings,
  changePages,
  currentPages,
  websitePaths,
} from "../starter/lib/public-pages.ts";
import { createStorage } from "../starter/lib/storage.ts";

const settings = parseBusinessSettings({
  schemaVersion: 1,
  name: "Harbor Kitchen",
  timeZone: "America/Los_Angeles",
  currency: "USD",
  category: "Lunch",
  locations: [{ id: "prep", name: "Prep room" }],
  primaryLocationId: "prep",
  enabledModules: ["overview", "catalog"],
  website: { description: "Lunch at the wharf" },
});
const form = (fields = {}) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const choices = { menuOrder: "category", marketDates: "next" };

test("page drafts use fixed destinations and leave the live settings intact until publication", () => {
  assert.deepEqual(currentPages(settings), {
    navigation: ["home", "menu", "schedule"],
    menuOrder: "recent",
    marketDates: "all",
  });
  assert.throws(() => applyPageDraft(settings));
  for (const [destinations, navigation] of [
    ["menu,schedule", ["home", "menu", "schedule"]],
    ["schedule,menu", ["home", "schedule", "menu"]],
    ["menu", ["home", "menu"]],
    ["schedule", ["home", "schedule"]],
    ["home", ["home"]],
  ]) {
    const saved = changePages(settings, "pages-draft", form({ ...choices, destinations }));
    assert.deepEqual(currentPages(saved), currentPages(settings));
    assert.deepEqual(saved.website.pagesDraft, { navigation, ...choices });
    assert.ok(Object.isFrozen(saved.website.pagesDraft.navigation));
    const live = changePages(saved, "pages-publish", form());
    assert.deepEqual(live, applyPageDraft(saved));
    assert.deepEqual(currentPages(live), saved.website.pagesDraft);
    assert.deepEqual(parseBusinessSettings(JSON.parse(JSON.stringify(live))), live);
    const disabled = parseBusinessSettings({
      ...saved,
      enabledModules: ["overview", "production"],
    });
    assert.throws(() => applyPageDraft(disabled));
    for (const action of ["pages-publish", "pages-draft", "pages-withdraw"])
      assert.throws(() => changePages(disabled, action, form({ ...choices, destinations })));
  }
  const withdrawn = changePages(settings, "pages-withdraw", form());
  assert.deepEqual(withdrawn.navigation, ["home"]);
  assert.deepEqual(withdrawn.website.pagesDraft, currentPages(settings));
  assert.throws(() => changePages(withdrawn, "pages-withdraw", form()));
});

test("unknown settings, duplicate destinations and partial page drafts fail closed", () => {
  const draft = { navigation: ["home", "menu"], ...choices };
  for (const patch of [
    { page: "/admin" },
    { navigation: ["home", "menu", "menu"] },
    { navigation: ["schedule"] },
    { navigation: ["home", "//outside.test"] },
    { marketDates: 2 },
    { menuOrder: "price" },
    { products: [] },
    { timeZone: "UTC" },
  ]) {
    assert.throws(() =>
      parseBusinessSettings({
        ...settings,
        website: { ...settings.website, pagesDraft: { ...draft, ...patch } },
      }),
    );
  }
  for (const listings of [{ ...choices, products: [] }, { menuOrder: "category" }, null])
    assert.throws(() =>
      parseBusinessSettings({ ...settings, website: { ...settings.website, listings } }),
    );
  for (const destinations of ["", "home,menu", "menu,menu", "/menu", "https://outside.test"])
    assert.throws(() => changePages(settings, "pages-draft", form({ ...choices, destinations })));
  assert.throws(() => changePages(settings, "pages-draft", form({ destinations: "menu" })));
});

function event(name, date, start, end) {
  return {
    visible: true,
    kind: "market",
    approval: { reviewed: true },
    draft: { name, address: "Market Square", date, start, end, actor: "private" },
  };
}
const events = (rows, iso, zone = settings.timeZone) =>
  arrangeListings(storefront(rows, {}, new Date(iso), zone), choices).markets;

test("the next market date advances after the last eligible local closing minute", () => {
  const stops = [
    event("Tomorrow", "2027-06-06", "09:00", "14:00"),
    event("Late", "2027-06-05", "18:00", "22:00"),
    event("Early", "2027-06-05", "09:00", "12:00"),
    { ...event("Private", "2027-06-04", "18:00", "21:00"), approval: { reviewed: false } },
    { ...event("Draft", "2027-06-05", "09:00", "10:00"), approval: null },
    { ...event("Withdrawn", "2027-06-05", "14:00", "23:00"), visible: false },
    event("Malformed", "2027-06-04", "23:00", "24:30"),
  ];
  const names = (iso, zone) => events(stops, iso, zone).map((m) => m.name);
  assert.deepEqual(names("2027-06-05T00:00Z"), ["Early", "Late"]);
  assert.deepEqual(names("2027-06-05T16:00Z"), ["Early", "Late"]);
  assert.deepEqual(names("2027-06-05T18:59:59.999Z"), ["Early", "Late"]);
  assert.deepEqual(names("2027-06-05T19:00Z"), ["Late"]);
  assert.deepEqual(names("2027-06-06T04:59Z"), ["Late"]);
  assert.deepEqual(names("2027-06-06T04:59Z", "Asia/Manila"), ["Tomorrow"]);
  assert.deepEqual(names("2027-06-06T05:00Z"), ["Tomorrow"]);
  assert.deepEqual(names("2027-06-06T21:00Z"), []);
  assert.doesNotMatch(JSON.stringify(events(stops, "2027-06-05T00:00Z")), /private|actor|approval/);
});

test("a market never reappears during the repeated hour and closes across a skipped minute", () => {
  const fall = [event("Fall", "2026-11-01", "00:30", "01:30")];
  assert.equal(events(fall, "2026-11-01T08:29Z").length, 1);
  assert.equal(events(fall, "2026-11-01T08:30Z").length, 0);
  assert.equal(events(fall, "2026-11-01T09:00Z").length, 0);
  assert.equal(events(fall, "2026-11-01T09:30Z").length, 0);
  const later = [event("Later", "2026-11-01", "00:30", "02:10")];
  assert.equal(events(later, "2026-11-01T09:45Z").length, 1);
  assert.equal(events(later, "2026-11-01T10:10Z").length, 0);
  const spring = [event("Spring", "2026-03-08", "01:00", "02:30")];
  assert.equal(events(spring, "2026-03-08T09:59Z").length, 1);
  assert.equal(events(spring, "2026-03-08T10:00Z").length, 0);
});

test("menu order follows review and current evidence, even on the same warm installation", async () => {
  const card = {
    id: "secret-card",
    archived: false,
    revision: 1,
    body: { lines: [{ ingredientId: "secret-grain", recipeId: "" }] },
  };
  const grain = { id: "secret-grain", revision: 1, archived: false, allergens_verified: true };
  function product(id, name, category) {
    const draft = {
      product: {
        id,
        name,
        category,
        recipeId: card.id,
        description: "Fresh",
        variants: [{ id: "box", units: 1, label: "Box", priceCents: 500, available: true }],
      },
      claims: [{ kind: "ingredients", text: "Reviewed flour" }],
    };
    return {
      kind: "product",
      visible: true,
      draft,
      approval: review(draft, evidence([card], [grain])),
    };
  }
  const rows = [
    product("roll", "Roll", "Breads"),
    product("apple", "Apple", "Fruit"),
    product("bun", "Bun", "Breads"),
    product("changed", "Changed", "Breads"),
    { ...product("draft", "Draft", "Breads"), approval: null },
    { ...product("gone", "Withdrawn", "Breads"), visible: false },
    event("Other", "2099-04-01", "09:00", "12:00"),
  ];
  rows[3].draft.product.name = "Unapproved";
  const reads = [];
  const pool = {
    async query(sql, args) {
      if (sql.includes('"operations".listings')) {
        assert.deepEqual(args, [true]);
        reads.push("listings");
        return { rows };
      }
      if (sql.includes("FROM recipe_cards")) {
        reads.push("cards");
        return { rows: [card] };
      }
      assert.match(sql, /FROM ingredient_catalog/);
      reads.push("stock");
      return { rows: [grain] };
    },
  };
  const site = (navigation = settings.navigation, listings = choices) =>
    createStorage(pool, {
      navigation,
      listings,
      timeZone: settings.timeZone,
      plan: { modules: settings.enabledModules },
      locationId: "prep",
      category: "Lunch",
      sizes: { 1: "One" },
    });
  const { publicView } = site();
  const menu = async (read = publicView) => (await read("menu")).products;
  const names = async (read) => (await menu(read)).map((item) => item.name);
  assert.deepEqual(await names(), ["Bun", "Roll", "Apple"]);
  assert.deepEqual(await names(site(settings.navigation, { menuOrder: "name" }).publicView), [
    "Apple",
    "Bun",
    "Roll",
  ]);
  assert.deepEqual(await names(site(settings.navigation, { menuOrder: "recent" }).publicView), [
    "Roll",
    "Apple",
    "Bun",
  ]);
  assert.match(JSON.stringify(await menu()), /Reviewed flour/);
  grain.revision++;
  assert.doesNotMatch(
    JSON.stringify(await menu()),
    /Reviewed flour|secret|Unapproved|Withdrawn|Draft|approval|Other/,
  );
  rows[0].visible = false;
  assert.deepEqual(await names(), ["Bun", "Apple"]);
  card.archived = true;
  assert.deepEqual(await menu(), []);
  reads.length = 0;
  assert.deepEqual(await site(["home", "menu"]).publicView("schedule"), {
    products: [],
    markets: [],
  });
  assert.deepEqual(await site(["home", "schedule"]).publicView("menu"), {
    products: [],
    markets: [],
  });
  assert.deepEqual(reads, []);
  assert.equal((await publicView("schedule")).markets[0].name, "Other");
  assert.deepEqual(reads, ["listings"]);
});

test("page publication and withdrawal refresh every public destination, drafts stay private", () => {
  const owner = ["/admin/settings/pages", "/admin/settings"];
  assert.deepEqual(websitePaths(false, "pages"), owner);
  assert.deepEqual(websitePaths(true, "pages"), [...owner, "/", "/menu", "/schedule"]);
  assert.deepEqual(websitePaths(true, "website"), [
    "/admin/settings/website",
    "/admin/settings",
    "/",
  ]);
});
