import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ownerAccess,
  configureAdmin,
  actionMessage,
  invalidateViews,
  scalar,
} from "@sabersams/culina-admin";
import { auditSource } from "@sabersams/culina-admin/boundaries";
import { market, storefront, product, scopedQuery } from "@sabersams/culina-catalog/listings";
import { bindEditor } from "@sabersams/culina-ui/editor";
import { bindStartClient } from "@sabersams/culina-ui/start-client";
import { bindLines } from "@sabersams/culina-ui/lines";
import { createKitchen } from "@sabersams/culina-kitchen";
import { performance as batchMargin } from "@sabersams/culina-costing/prices";

test("session identity, feature and owner checks run again on every direct write", async () => {
  const config = configureAdmin({
    name: "Shop",
    accent: "#123456",
    sidebar: "#123456",
    features: ["recipes"],
    roles: ["owner"],
    navigation: [],
  });
  let actor = "22";
  const run = (area = "recipes") =>
    ownerAccess("github", "22", area, "write", config, async () =>
      actor ? { actorId: actor, role: "owner" } : null,
    );
  assert.equal((await run()).status, "ok");
  assert.equal((await run("purchasing")).status, "disabled");
  assert.equal((await run("inventory")).status, "disabled");
  actor = "23";
  assert.equal((await run()).status, "denied");
  actor = "";
  assert.equal((await run()).status, "denied");
  const f = new FormData();
  f.set("qty", " 0 ");
  assert.equal(scalar(f, "qty"), "0");
  f.append("qty", "5");
  assert.equal(scalar(f, "qty"), "");
  assert.equal(actionMessage(new Error("database secret"), [RangeError], "Retry"), "Retry");
  const paths = [];
  invalidateViews((...args) => paths.push(args), true);
  assert.deepEqual(paths, [["/admin", "layout"], ["/"]]);
});
test("calendar projection ends at local closing time, excludes withdrawn records and private fields", () => {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    name: "Market",
    address: "Park",
    date: "2027-06-05",
    start: "08:00",
    end: "12:00",
  }))
    f.set(k, v);
  const draft = market(f),
    row = {
      visible: true,
      approval: { reviewed: true },
      kind: "market",
      draft: { ...draft, actor: "secret" },
    };
  const read = (time) =>
    storefront([row], { cards: [], stock: [] }, new Date("2027-06-05T" + time + "Z")).markets;
  assert.deepEqual(read("18:59"), [draft]);
  assert.deepEqual(read("19:00"), []);
  row.draft.address = { internal: "secret" };
  assert.deepEqual(read("18:59"), []);
  row.draft = { ...draft, end: "25:00" };
  assert.deepEqual(read("18:59"), []);
  row.draft = draft;
  row.visible = false;
  assert.deepEqual(read("18:59"), []);
  f.set("date", "2027-02-29");
  assert.throws(() => market(f));
  f.set("price4", "8.50");
  f.set("category", "Baked");
  f.set("recipe", "abc");
  f.set("description", "Fresh");
  assert.equal(product(f, { 4: "Four" }, "box-").product.variants[0].priceCents, 850);
  assert.throws(() => scopedQuery(() => {}, "invalid.schema"));
  assert.equal(batchMargin({ cents: 100, prices: [] }, [{ units: 4, count: 1 }]), null);
});
test("both kitchens can start empty and retain their own recipe category and stock labels", () => {
  const never = () => {
    throw Error("server mutation during render");
  };
  for (const category of ["Cookies", "marinade"]) {
    const Editor = bindEditor({
      categories: [category],
      defaultCategory: category,
      changeIngredient: never,
      changeRecipe: never,
      createPortal: never,
    });
    const html = renderToStaticMarkup(createElement(Editor, { stock: [], cards: [] }));
    assert.ok(html.includes(category));
    assert.match(html, /Add at least one ingredient/);
  }
  const Lines = bindLines({ createPortal: never, createRecipeIngredient: never });
  assert.match(
    renderToStaticMarkup(createElement(Lines, { initial: [], options: [] })),
    /New ingredient/,
  );
  const Count = bindStartClient({ startCountSession: never, stockName: "Front kitchen" });
  assert.match(
    renderToStaticMarkup(createElement(Count, { sessions: [] })),
    /Front kitchen inventory/,
  );
  assert.throws(
    () =>
      createKitchen({ categories: ["Food"], locationId: "shop", countPolicy: "unknown", db: {} }),
    /count policy/,
  );
});
test("application ownership checks detect added SQL, internal imports and copied implementations", () => {
  for (const s of [
    'const q="UPDATE inventory SET qty=0"',
    'import "@sabersams/culina-db/dist/index.js"',
    "function createScanQueue(){}",
  ])
    assert.ok(auditSource("lib/demo.ts", s).length);
  assert.deepEqual(
    auditSource("app/page.tsx", 'import {bindEditor} from "@sabersams/culina-ui/editor"'),
    [],
  );
});
