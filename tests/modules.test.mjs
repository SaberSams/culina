import {
  moduleIds,
  moduleRegistry,
  moduleForCommand,
  isExtension,
} from "@sabersams/culina-admin/registry";
import { PGlite } from "@electric-sql/pglite";
import { initialize, initializeModules, provision } from "@sabersams/culina-db/migrations";
import { priceBook } from "@sabersams/culina-costing/prices";
import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { renderModule, submitModule, recipePhoto } from "@sabersams/culina-ui/modules";
import { createKitchen } from "@sabersams/culina-kitchen";
import { randomUUID } from "node:crypto";

const form = (values = {}) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values))
    for (const item of [value].flat()) data.append(key, item);
  return data;
};
const card = {
  id: "card",
  reference: "A-00",
  revision: 1,
  archived: false,
  has_photo: false,
  body: {
    name: "Test base",
    category: "Assembly",
    yield: "4 pieces",
    portion: "1",
    equipment: "",
    prep: "",
    cook: "",
    method: "Mix",
    storage: "",
    notes: "",
    allergenNote: "",
    steps: ["Stir"],
    lines: [{ label: "Flour", amount: "1 g", ingredientId: "flour", stage: "", recipeId: "" }],
  },
};
function fixture(role = "owner") {
  const metrics = [],
    calls = [],
    refresh = [];
  const kitchen = {
    listCards: async () => [card],
    listIngredients: async () => [],
    inventoryDetails: async () => ({
      balances: [
        {
          ingredient_id: "flour",
          name: "Flour",
          quantity: null,
          unit: "g",
          preferred_unit: "g",
          location_id: "store",
          package_unit: null,
        },
      ],
      history: [],
    }),
    barcodeCatalog: async () => ({
      products: [],
      ingredients: [
        { id: "flour", name: "Flour", unit: "g", preferred_unit: "g", package_unit: null },
      ],
    }),
    listCountSessions: async () => [],
    readCountSession: async () => null,
    supplierDirectory: async () => ({ suppliers: [], ingredients: [] }),
    purchaseOrderList: async () => [],
    purchaseOrderOptions: async () => ({ suppliers: [], ingredients: [] }),
    purchaseOrderDetail: async (id) => ({
      order: { id, status: "submitted", supplier_name: "Mill" },
      receipts: [],
      events: [],
      items: [
        {
          id: "line",
          ingredient_name: "Flour",
          quantity_ordered: "2",
          quantity_received: "0",
          unit: "kg",
        },
      ],
    }),
    validateOrder: createKitchen({ locationId: "store", categories: ["Assembly"] }).validateOrder,
  };
  const stock = { kitchen, stockName: "Pantry" };
  const services = {
    overview: {
      metrics: async (key) => {
        metrics.push(key);
        return [{ label: key, value: 1 }];
      },
    },
    inventory: stock,
    purchasing: stock,
    recipes: { kitchen, categories: ["Assembly"] },
    costing: { kitchen, quotes: async () => [] },
    production: {
      store: { list: async () => [], create: async (...args) => calls.push(args) },
      options: async () => ({ markets: [], choices: [] }),
    },
    catalog: {
      store: {
        list: async () => [],
        save: async (...args) => {
          calls.push(args);
          return "new";
        },
        change: async (...args) => calls.push(args),
      },
      kitchen,
      prefix: "p-",
      sizes: { 1: "Single" },
    },
  };
  const features = ["inventory", "recipes", "purchasing"];
  const dest = (key) => ({ href: "/ops/" + key, label: key });
  const scope = {
    config: {
      admin: {
        name: "North",
        accent: "#1f2345",
        sidebar: "#253149",
        features,
        roles: ["owner", "employee", "manager"],
        navigation: ["overview", ...features].map((area) => ({ area, ...dest(area) })),
      },
      extensions: Object.fromEntries(["catalog", "production", "costing"].map((k) => [k, dest(k)])),
    },
    services,
    lookup: async () => ({ actorId: "42", active: true, role }),
    authorizeExtension: async () => true,
  };
  const host = {
    routes: { href: (key) => dest(key).href, invalidate: async (...args) => refresh.push(args) },
    verifiedIdentity: async () => ({ provider: "github", subject: "42" }),
    withInstallation: (_, work) => work(scope),
  };
  const render = async (module, query) =>
    renderToStaticMarkup(await renderModule(host, {}, module, assert.fail, query));
  const submit = (cmd, input) => submitModule(host, {}, cmd, input);
  return { render, submit, scope, services, kitchen, metrics, calls, refresh, host };
}
test("server screens compose kitchen workflows and isolated extension states", async () => {
  const { render, services } = fixture();
  for (const [key, query, pattern] of [
    ["overview", {}, /culina-metrics/],
    ["inventory", {}, /Record inventory movement/],
    ["inventory", { view: "ingredients" }, /ingredient/i],
    ["inventory", { view: "barcodes" }, /name="barcode"/],
    ["inventory", { view: "counts" }, /Start count/],
    ["inventory", { view: "counts", id: "missing" }, /unavailable/],
    ["purchasing", {}, /No active suppliers/],
    ["purchasing", { view: "suppliers" }, /name="contact_name"/],
    ["purchasing", { id: "order" }, /Confirm delivery/],
    ["recipes", {}, /Test base/],
    ["costing", {}, /Cost incomplete/],
    ["costing", { runs: "-1" }, /Check the recipe/],
    ["production", {}, /Planning requires/],
    ["catalog", {}, /Save product draft/],
  ]) {
    const html = await render(key, query);
    assert.match(html, pattern, key + " " + JSON.stringify(query));
    assert.doesNotMatch(html, /href="\/admin|Unable to load/);
  }
  services.costing.quotes = async () => {
    throw Error("private connection detail");
  };
  const failed = await render("costing");
  assert.match(failed, /role="alert"/);
  assert.doesNotMatch(failed, /private connection/);
});
test("disabled modules, hidden metrics, revoked users and read-only access fail closed", async () => {
  const { render, metrics, scope, submit, kitchen, host } = fixture("employee");
  await render("overview");
  assert.deepEqual(metrics, ["overview", "recipes"]);
  const recipe = await render("recipes");
  assert.match(recipe, /Stir/);
  assert.doesNotMatch(recipe, /form|Edit recipe/);
  assert.equal(await render("inventory"), "");
  scope.lookup = async () => ({ active: true, actorId: "42", role: "manager" });
  assert.doesNotMatch(await render("inventory"), /<form/);
  let writes = 0;
  kitchen.saveIngredient = async () => writes++;
  assert.equal((await submit("ingredient", form())).ok, false);
  scope.lookup = async () => ({ active: true, actorId: "42", role: "owner" });
  scope.config.admin.features = ["recipes"];
  assert.equal((await submit("ingredient", form())).ok, false);
  assert.equal(await render("purchasing"), "");
  scope.authorizeExtension = async (_, key, op) => key === "catalog" && op === "read";
  assert.doesNotMatch(await render("catalog"), /Save product/);
  assert.equal((await submit("draft", form())).ok, false);
  scope.config.admin.features.push("inventory");
  host.verifiedIdentity = async () => ({ provider: "google", subject: "42" });
  assert.equal((await submit("ingredient", form())).ok, false);
  scope.lookup = async () => null;
  assert.equal((await submit("ingredient", form())).ok, false);
  assert.equal((await submit("constructor", form())).ok, false);
  assert.equal(writes, 0);
});
test("mutation adapters preserve actor, operation, scan, order and receipt identifiers", async () => {
  const { kitchen, submit, calls, refresh, host } = fixture();
  kitchen.recordMovement = async (input) => calls.push(input);
  const movement = form({
    actor: "999",
    reason: "test",
    ingredient: "flour",
    kind: "receive",
    operation: randomUUID(),
    unit: "g",
    quantity: "1",
  });
  assert.equal((await submit("movement", movement)).ok, false);
  movement.delete("actor");
  assert.equal((await submit("movement", movement)).ok, true);
  assert.equal(calls[0].actor, "42");
  assert.equal(calls[0].operation, movement.get("operation"));
  kitchen.scanContainer = async (...args) => {
    calls.push(args);
    return { name: "Package", unit: "g", quantity: "12" };
  };
  await submit("scan", form({ session_id: "s", scan_id: "same", barcode: "0012" }));
  assert.deepEqual(calls[1], ["s", "same", "0012", "42"]);
  kitchen.writePurchaseOrder = async (input) => {
    calls.push(input);
    return "new";
  };
  const order = form({
    supplier_id: randomUUID(),
    destination_location_id: "other",
    ingredient_id: "flour",
    quantity_ordered: "2",
    unit_price: "",
    order_unit: "kg",
  });
  assert.equal((await submit("order", order)).ok, false);
  order.delete("destination_location_id");
  assert.equal((await submit("order", order)).id, "new");
  assert.equal(calls[2].draft.destination_location_id, "store");
  kitchen.receiveOrder = async (input) => calls.push(input);
  const receipt = form({
    order_id: "new",
    receipt_id: "r",
    reference: "ticket",
    line_id: ["a", "b"],
    quantity: ["0", "1"],
    price: ["", "3"],
  });
  await submit("receive", receipt);
  assert.deepEqual(calls[3].lines, [{ id: "b", quantity: "1", price: "3" }]);
  assert.equal(calls[3].receipt, "r");
  receipt.append("price", "1");
  assert.equal((await submit("receive", receipt)).ok, false);
  kitchen.activateSupplier = async () => [];
  assert.equal((await submit("supplierStatus", form({ id: "1", active: "true" }))).ok, false);
  assert.equal(refresh.length, 4);
  host.routes.invalidate = async () => {
    throw Error("private");
  };
  kitchen.saveCard = async (change, actor) => {
    calls.push([change, actor]);
    return card;
  };
  const result = await submit("recipe", {
    intent: "edit",
    id: "card",
    revision: 1,
    body: card.body,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.card, card);
  assert.match(result.message, /Refresh/);
  assert.equal(calls[4][1], "42");
});
test("a new installation can price ingredients before creating its first recipe", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await initialize(db);
  await provision(db, { ownerGithubId: "42", locationId: "store", locationName: "Kitchen" });
  await initializeModules(db, {
    locationId: "store",
    schema: "ops",
    modules: ["overview", "costing"],
  });
  const run = async (sql, args) => (await db.query(sql, args)).rows;
  const prices = priceBook(run, "ops");
  const { kitchen, services, submit, render, refresh, host } = fixture();
  services.costing = { kitchen, quotes: prices.history, recordPrice: prices.record };
  kitchen.listCards = async () => [];
  assert.match(await render("costing"), /Add an active ingredient/);
  await run(`INSERT INTO ingredient_catalog(id,name,unit,unit_dimension,preferred_unit,archived)
    VALUES ('flour','Flour','g','mass','kg',false), ('old','Retired item','g','mass','g',true)`);
  kitchen.listIngredients = async (includeSuppliers) => {
    assert.equal(includeSuppliers, false);
    return run("SELECT *, 'private-marker' AS notes FROM ingredient_catalog");
  };
  const tree = await renderModule(host, {}, "costing", assert.fail);
  const html = renderToStaticMarkup(tree);
  assert.match(html, /Save ingredient price/);
  assert.match(html, /Add an active recipe/);
  const props = JSON.stringify(tree.props);
  assert.match(props, /"units":\["g","kg","oz","lb"\]/);
  assert.doesNotMatch(props, /Retired item|private-marker/);
  const id = html.match(/name="id" value="([^"]+)"/)[1];
  const price = {
    id,
    ingredient: "flour",
    date: "2020-02-01",
    quantity: "1",
    unit: "kg",
    dollars: "10.00",
    source: "Test invoice",
  };
  for (const invalid of [
    { actor: "999" },
    { id: "bad" },
    { date: "2020-02-31" },
    { date: "9999-01-01" },
    { ingredient: "old" },
    { quantity: "0" },
    { unit: "cup" },
    { dollars: "2.501" },
    { dollars: "-1" },
    { source: "" },
    { source: ["one", "two"] },
  ]) {
    const result = await submit("price", form({ ...price, ...invalid }));
    assert.equal(result.ok, false, JSON.stringify(invalid));
    assert.ok(result.message);
  }
  assert.deepEqual(await prices.history(), []);
  assert.deepEqual(await submit("price", form(price)), {
    ok: true,
    message: "Ingredient price saved.",
  });
  assert.equal((await submit("price", form(price))).ok, false);
  assert.deepEqual(await run("SELECT recorded_by FROM ops.ingredient_prices"), [
    { recorded_by: "42" },
  ]);
  assert.deepEqual(refresh, [[["costing", "overview"], false]]);
  kitchen.listCards = async () => [card];
  assert.match(await render("costing", { day: "2020-01-31" }), /Cost incomplete/);
  const estimate = await render("costing", { day: price.date });
  assert.match(estimate, /Recipe cost · \$0\.01/);
  assert.match(estimate, /Test invoice/);
});

test("quote-only hosts and denied costing writes keep the estimator read-only", async () => {
  const { services, kitchen, render, submit, scope, refresh } = fixture();
  kitchen.listIngredients = assert.fail;
  for (const writable of [false, true]) {
    if (writable) {
      services.costing.recordPrice = assert.fail;
      scope.authorizeExtension = async (_, key, op) => key === "costing" && op === "read";
    }
    const html = await render("costing");
    assert.match(html, /Read only/);
    assert.match(html, /Calculate/);
    assert.doesNotMatch(html, /Save ingredient price/);
    assert.equal((await submit("price", form({ id: randomUUID() }))).ok, false);
  }
  assert.deepEqual(refresh, []);
});

test("catalog approval re-reads revisions, rejects submitted approval and blocks stale changes", async () => {
  const { services, submit, calls, refresh } = fixture();
  const draft = form({
    kind: "market",
    name: "Town",
    address: "Main",
    date: "2027-03-03",
    start: "08:00",
    end: "12:00",
  });
  assert.equal((await submit("draft", draft)).id, "new");
  services.catalog.store.list = async () => [
    { id: "new", revision: 2, kind: "market", draft: calls[0][2] },
  ];
  assert.equal((await submit("publish", form({ id: "new", revision: "1" }))).ok, false);
  assert.equal(
    (await submit("publish", form({ id: "new", revision: "2", approval: "injected" }))).ok,
    false,
  );
  assert.equal(calls.length, 1);
  await submit("publish", form({ id: "new", revision: "2" }));
  assert.deepEqual(calls[1], ["42", "new", 2, { reviewed: true }]);
  assert.equal(refresh[1][1], true);
  const batch = form({ intent: "plan" });
  await submit("batch", batch);
  assert.deepEqual(calls[2], ["42", batch]);
});

test("photo access and extension controls honor fresh server policy", async () => {
  const { host, scope, kitchen, render, services } = fixture();
  let reads = 0;
  kitchen.listCards = async () => [{ ...card, has_photo: true }];
  kitchen.readPhoto = async () => {
    reads++;
    return Buffer.from([1, 2]);
  };
  assert.deepEqual(await recipePhoto(host, {}, "card"), new Uint8Array([1, 2]));
  scope.config.admin.features = ["inventory"];
  assert.equal(await recipePhoto(host, {}, "card"), null);
  assert.equal(reads, 1);
  services.production.store.list = async () => [
    {
      id: "batch",
      state: "planned",
      plan: {
        name: "Test",
        expected: 2,
        planned: [{ units: 1, label: "Each", count: 2 }],
        costing: { cents: 100 },
        lines: [],
        steps: [],
      },
    },
  ];
  scope.authorizeExtension = async (_, key, op) => key === "production" && op === "read";
  const html = await render("production");
  assert.match(html, /2 pieces/);
  assert.doesNotMatch(html, /Frozen cost|Confirm packing/);
});
test("product approval uses fresh evidence and edits preserve the product identifier", async () => {
  const { services, submit, calls } = fixture();
  const draft = form({
    kind: "product",
    recipe: "card",
    name: "Sample",
    category: "Box",
    description: "Example",
    price1: "2.50",
  });
  assert.equal((await submit("draft", draft)).ok, true);
  const stored = calls[0][2];
  services.catalog.store.list = async () => [
    { id: "p", kind: "product", draft: stored, revision: 4 },
  ];
  draft.set("id", "p");
  draft.set("revision", "4");
  await submit("draft", draft);
  assert.equal(calls[1][2].product.id, stored.product.id);
  assert.equal(calls[1][4], 4);
  const publish = form({ id: "p", revision: "4" });
  assert.equal((await submit("publish", publish)).ok, true);
  assert.ok(calls[2][3].digest);
  services.catalog.kitchen.listCards = async () => [{ ...card, archived: true }];
  assert.equal((await submit("publish", publish)).ok, false);
  publish.append("revision", "4");
  assert.equal((await submit("withdraw", publish)).ok, false);
  assert.equal(calls.length, 3);
});

test("disabled modules and revoked accounts stop every command before input processing", async () => {
  const commands = moduleIds.flatMap((id) => moduleRegistry[id].commands);
  for (const mode of ["disabled", "revoked", "signed-out", "manager", "mismatch", "write-only"]) {
    const { host, scope, refresh, submit } = fixture(mode === "manager" ? "manager" : "owner");
    if (mode === "disabled") {
      scope.config.admin.features = [];
      scope.config.extensions = {};
    }
    if (mode === "revoked")
      scope.lookup = async () => ({ active: false, actorId: "42", role: "owner" });
    if (mode === "signed-out") host.verifiedIdentity = async () => null;
    if (mode === "mismatch")
      scope.lookup = async () => ({ active: true, actorId: "99", role: "owner" });
    if (mode === "write-only") scope.authorizeExtension = async (_, key, op) => op === "write";
    for (const command of commands) {
      if (mode === "write-only" && !isExtension(moduleForCommand(command))) continue;
      let touched = false;
      const input = new Proxy(form(), {
        get() {
          touched = true;
          throw Error("unexpected input access");
        },
        has() {
          touched = true;
          throw Error("unexpected input access");
        },
      });
      assert.equal((await submit(command, input)).ok, false, mode + command);
      assert.equal(touched, false, mode + command);
    }
    assert.deepEqual(refresh, []);
    if (["disabled", "revoked", "signed-out"].includes(mode)) {
      for (const key of ["inventory", "recipes", "purchasing", "catalog", "production", "costing"])
        assert.equal(await renderModule(host, {}, key, assert.fail), null, mode + key);
      assert.equal(await recipePhoto(host, {}, "card"), null);
    }
  }
});

test("calculator and planning props exclude extra adapter fields before rendering", async () => {
  const { host, services } = fixture();
  const privateData = { internal: "private-marker" };
  services.costing.quotes = async () => [
    {
      ingredientId: "flour",
      name: "Flour",
      date: "2026-01-01",
      unit: "g",
      quantity: "100",
      dollars: "2",
      currency: "USD",
      source: "Manual",
      ...privateData,
    },
  ];
  services.production.options = async () => ({
    markets: [{ id: "m", name: "Weekend", date: "2026-01-02", revision: 1, ...privateData }],
    choices: [
      {
        id: "p",
        name: "Loaf",
        revision: 1,
        cardRevision: 1,
        yield: "1",
        reference: "A-00",
        sizes: [{ label: "Single", units: 1, ...privateData }],
        ...privateData,
      },
    ],
  });
  for (const [key, pattern] of [
    ["costing", /Manual/],
    ["production", /Single/],
  ]) {
    const tree = await renderModule(host, {}, key, assert.fail, { day: "2026-01-02" });
    const props = JSON.stringify(tree.props);
    assert.match(props, pattern);
    assert.doesNotMatch(props, /private-marker/);
  }
});

test("independent databases isolate identical actors, records, photos and retry keys", async (t) => {
  const { host } = fixture();
  const scopes = new Map();
  host.withInstallation = (request, work) =>
    scopes.has(request) ? work(scopes.get(request)) : null;
  async function install(name, byte) {
    const db = new PGlite();
    t.after(() => db.close());
    await initialize(db);
    await provision(db, { ownerGithubId: "42", locationId: "store", locationName: name });
    await db.query(
      "INSERT INTO ingredient_catalog(id,name,unit,unit_dimension,preferred_unit) VALUES ('flour',$1,'g','mass','g')",
      [name],
    );
    await db.query(
      "INSERT INTO inventory_balances(ingredient_id,location_id,quantity) VALUES ('flour','store',0)",
    );
    await db.query("INSERT INTO recipe_cards(id,body,photo) VALUES ('card',$1,$2)", [
      JSON.stringify(card.body),
      new Uint8Array([byte]),
    ]);
    const query = async (text, args = []) => {
      const result = await db.query(text, args);
      return { ...result, rowCount: result.rows.length || result.affectedRows };
    };
    const sql = (parts, ...args) =>
      query(
        parts.reduce((s, p, i) => s + "$" + i + p),
        args,
      ).then((result) => result.rows);
    sql.transaction = (queries) => Promise.all(queries);
    sql.query = async (text, args) => (await query(text, args)).rows;
    const kitchen = createKitchen({
      categories: ["Assembly"],
      locationId: "store",
      db: {
        sql: () => sql,
        pool: () => ({ connect: async () => ({ query, release() {} }), async end() {} }),
      },
    });
    const { scope } = fixture();
    scope.services.inventory.kitchen = kitchen;
    scope.services.recipes.kitchen = kitchen;
    scope.lookup = async ({ subject }) =>
      (
        await query(
          'SELECT github_id AS "actorId",active,role FROM manager_accounts WHERE github_id=$1',
          [subject],
        )
      ).rows[0];
    const request = {};
    scopes.set(request, scope);
    return {
      db,
      request,
      balance: async () =>
        (await query("SELECT quantity::int AS n FROM inventory_balances")).rows[0].n,
    };
  }
  const a = await install("NorthFlour", 1),
    b = await install("SouthFlour", 2);
  const operation = randomUUID();
  const move = async (target, quantity, extra = {}) =>
    (
      await submitModule(
        host,
        target.request,
        "movement",
        form({
          ...extra,
          ingredient: "flour",
          operation,
          quantity,
          unit: "g",
          kind: "receive",
          reason: "test",
        }),
      )
    ).ok;
  const screen = async (target) =>
    renderToStaticMarkup(await renderModule(host, target.request, "inventory", assert.fail));
  assert.match(await screen(a), /NorthFlour/);
  assert.doesNotMatch(await screen(a), /SouthFlour/);
  assert.deepEqual(await recipePhoto(host, a.request, "card"), new Uint8Array([1]));
  assert.equal(
    await move(a, "3", { actor: "999", installation: "South", locationId: "wrong" }),
    false,
  );
  assert.equal(await a.balance(), 0);
  assert.equal(await move(a, "3"), true);
  assert.equal(await move(a, "3"), true);
  assert.equal(await move(a, "4"), false);
  assert.equal(await b.balance(), 0);
  assert.equal(await move(b, "5"), true);
  await a.db.query("UPDATE manager_accounts SET active=false");
  assert.equal(await screen(a), "");
  assert.equal(await recipePhoto(host, a.request, "card"), null);
  assert.equal(await move(a, "3"), false);
  assert.equal(await move({ request: {} }, "3"), false);
  assert.equal(await a.balance(), 3);
  assert.equal(await b.balance(), 5);
  assert.match(await screen(b), /SouthFlour/);
  assert.doesNotMatch(await screen(b), /NorthFlour/);
  assert.deepEqual(await recipePhoto(host, b.request, "card"), new Uint8Array([2]));
  await b.db.query("UPDATE recipe_cards SET archived=true");
  assert.equal(await scopes.get(b.request).services.recipes.kitchen.readPhoto("card"), undefined);
});

test("Purchasing history is read-only for managers and corrections require explicit intent", async () => {
  const { kitchen, scope, render, submit, calls, refresh } = fixture("manager");
  const id = randomUUID();
  const receipt = randomUUID();
  const detail = await kitchen.purchaseOrderDetail(id);
  detail.order.status = "partially_received";
  detail.items[0].quantity_received = "1";
  detail.receipts = [
    { id: receipt, reference: "R-1", contents: "Flour × 1 kg", notes: "Intact", reversed: false },
  ];
  detail.events = [{ id: "19", action: "delivery_received", actor_id: "private-marker" }];
  kitchen.purchaseOrderDetail = async () => detail;
  kitchen.adjustDelivery = async (input) => calls.push(input);
  const screen = () => render("purchasing", { id });
  const read = await screen();
  assert.match(read, /R-1 · Active/);
  assert.match(read, /Flour × 1 kg/);
  assert.match(read, /Intact/);
  assert.doesNotMatch(read, /<form|Reverse this delivery|Close remaining quantity|private-marker/);
  const data = {
    order_id: id,
    event_id: "19",
    action: "reverse",
    receipt_id: receipt,
    reason: "  Incorrect ticket  ",
    confirm: "yes",
  };
  const adjust = (change = {}) => submit("adjust", form({ ...data, ...change }));
  assert.equal((await adjust()).ok, false);
  scope.lookup = async () => ({ active: true, actorId: "42", role: "owner" });
  const owner = await screen();
  assert.match(owner, /Reverse this delivery/);
  assert.match(owner, /Close remaining quantity/);
  assert.match(owner, /name="event_id" value="19"/);
  assert.match(owner, /name="reason"/);
  assert.match(owner, /name="confirm"/);
  for (const invalid of [
    { actor: "999" },
    { action: "close" },
    { action: "unknown" },
    { action: ["reverse", "close"] },
    { receipt_id: [] },
    { receipt_id: "invalid" },
    { event_id: [] },
    { confirm: [] },
    { confirm: "no" },
    { reason: " " },
    { reason: "x".repeat(501) },
  ])
    assert.equal((await adjust(invalid)).ok, false);
  assert.deepEqual(calls, []);
  assert.deepEqual(refresh, []);
  assert.equal((await adjust()).ok, true);
  assert.deepEqual(calls, [
    { actor: "42", id, receipt, reason: "Incorrect ticket", expectedEventId: "19" },
  ]);
  assert.deepEqual(refresh, [[["purchasing", "overview", "inventory", "costing"], false]]);
});
