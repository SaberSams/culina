import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { moduleIds, moduleRegistry } from "@sabersams/culina-admin/registry";
import { createNextDashboardHost } from "@sabersams/culina-dashboard/server";
import { createStorage } from "../starter/lib/storage.ts";

const origin = "https://bakery.example.test";
const id = randomUUID();
const body = {
  name: "Roll",
  category: "Breads",
  yield: "2 pieces",
  portion: "1",
  equipment: "",
  prep: "",
  cook: "",
  method: "Mix",
  storage: "",
  notes: "Owner notes",
  allergenNote: "",
  steps: ["Mix"],
  lines: [{ ingredientId: "grain", recipeId: "", amount: "100 g", label: "Grain", stage: "" }],
};
const market = {
  kind: "market",
  name: "Market",
  date: "2099-04-02",
  start: "08:00",
  end: "11:00",
  address: "Square",
};
const card = { id, body, reference: "B-00", revision: 1, archived: false, has_photo: true };
const payloads = {
  ingredient: { intent: "create", name: "Grain", category: "Dry", preferred_unit: "g" },
  movement: {
    ingredient: "grain",
    operation: id,
    kind: "receive",
    unit: "g",
    quantity: "10",
    reason: "New",
  },
  unit: { ingredient: "grain", preferred_unit: "g" },
  barcode: {
    barcode: "0012",
    ingredient_id: "grain",
    name: "Bag",
    package_quantity: "10",
    package_unit: "g",
  },
  barcodeStatus: { barcode: "0012", active: "true" },
  start: { notes: "Open" },
  scan: { session_id: id, scan_id: id, barcode: "0012" },
  undo: { session_id: id, scan_id: id },
  loose: { session_id: id, ingredient_id: "grain", quantity: "2", unit: "g" },
  finish: { session_id: id, mode: "cancel" },
  supplier: { name: "Mill" },
  supplierStatus: { id, active: "true" },
  link: { supplier_id: id, ingredient_id: "grain" },
  prefer: { ingredient_id: "grain", supplier_id: id },
  order: {
    supplier_id: id,
    ingredient_id: "grain",
    quantity_ordered: "2",
    order_unit: "kg",
    unit_price: "5",
  },
  transition: { id, target: "submitted" },
  adjust: { action: "close", confirm: "yes", order_id: id, event_id: "1", reason: "Done" },
  receive: {
    order_id: id,
    receipt_id: id,
    reference: "Delivery",
    line_id: id,
    quantity: "2",
    price: "2",
  },
  recipe: { intent: "edit", id, revision: 1, body },
  price: {
    id,
    ingredient: "grain",
    date: "2020-01-01",
    quantity: "1",
    unit: "kg",
    dollars: "4",
    source: "Invoice",
  },
  batch: {
    id,
    intent: "plan",
    market: id,
    product: id,
    productRevision: 1,
    cardRevision: 1,
    marketRevision: 1,
    perBatch: 2,
    pack1: 2,
    samples: 0,
  },
  draft: market,
  publish: { id, revision: 1 },
  withdraw: { id, revision: 1 },
};
function input(command, extra = {}) {
  const values = { ...payloads[command], ...extra };
  if (command === "recipe") return values;
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

function fixture(enabledModules = moduleIds) {
  const state = { access: "owner", verified: 0, lookups: 0, calls: [] };
  const { kitchen, services } = createStorage(
    { query: assert.fail, connect: assert.fail },
    {
      plan: { modules: enabledModules },
      navigation: ["home", "menu", "schedule"],
      category: "Breads",
      stockName: "Prep",
      locationId: "prep",
      sizes: { 1: "Single" },
    },
  );
  const record = (key, result) => () => {
    state.calls.push(key);
    return result;
  };
  const extra = {
    ...card,
    internal: "private-marker",
    body: {
      ...body,
      private: "private-marker",
      lines: [{ ...body.lines[0], extra: "private-marker" }],
    },
  };
  const reads = {
    listCards: [extra],
    saveCard: extra,
    listIngredients: [],
    inventoryDetails: { balances: [], history: [] },
    purchaseOrderList: [],
    purchaseOrderOptions: { ingredients: [], suppliers: [] },
    readPhoto: Uint8Array.of(1, 2),
    scanContainer: { name: "Bag", quantity: 10, unit: "g" },
  };
  const recording = Object.fromEntries(
    Object.keys(kitchen).map((key) => [key, record(key, reads[key] ?? [id])]),
  );
  for (const service of Object.values(services))
    if ("kitchen" in service) service.kitchen = recording;
  services.overview.metrics = (key) => record("metric:" + key, [])();
  services.costing.quotes = record("quotes", []);
  services.costing.recordPrice = record("price");
  services.catalog.store = {
    list: record("list", [{ id, revision: 1, kind: "market", draft: market }]),
    save: record("save", id),
    change: record("change"),
  };
  services.production = {
    options: record("options", { markets: [], choices: [] }),
    store: { list: record("batches", []), create: record("create"), advance: record("advance") },
  };
  const host = createNextDashboardHost({
    settings: { name: "Bakery", enabledModules, roles: ["owner", "manager", "employee"] },
    services,
    origin,
    verifySession: async () => {
      state.verified++;
      return state.access === "anonymous" ? null : { provider: "github", subject: "101" };
    },
    lookup: async () => {
      state.lookups++;
      return {
        actorId: state.access === "mismatch" ? "202" : "101",
        active: state.access !== "revoked",
        role: ["manager", "employee"].includes(state.access) ? state.access : "owner",
      };
    },
    authorizeExtension: async () => true,
    requestOrigin: async () => origin,
    revalidatePath: record("refresh"),
  });
  function reset() {
    state.calls = [];
    state.lookups = state.verified = 0;
  }
  function once() {
    assert.equal(state.verified, 1);
    assert.equal(state.lookups, state.access === "anonymous" ? 0 : 1);
  }
  return { host, state, reset, once, recording };
}

const access = {
  owner: moduleIds,
  manager: ["overview", "inventory", "purchasing", "recipes"],
  employee: ["overview", "recipes"],
  anonymous: [],
  revoked: [],
  mismatch: [],
};
test("the same tab rechecks identity, membership, metrics, photo and all 24 commands after each access change", async () => {
  const { host, state, reset, once } = fixture();
  assert.equal(Object.keys(payloads).length, 24);
  for (const [role, allowed] of Object.entries(access)) {
    state.access = role;
    reset();
    assert.equal(await host.canEnter(), !!allowed.length);
    once();
    assert.deepEqual(state.calls, []);
    for (const module of moduleIds) {
      reset();
      const page = await host.page(module, {}, host.action);
      once();
      assert.equal(!!page, allowed.includes(module), role + " " + module);
      if (!page) assert.deepEqual(state.calls, []);
      else {
        const html = renderToStaticMarkup(page);
        assert.doesNotMatch(html, /Unable to load this screen|private-marker/);
        for (const target of moduleIds)
          assert.equal(
            html.includes('href="/admin/' + target + '"'),
            allowed.includes(target),
            role + " " + module + " link to " + target,
          );
        if (module === "overview")
          assert.deepEqual(
            state.calls,
            allowed.map((key) => "metric:" + key),
          );
      }
      for (const command of moduleRegistry[module].commands) {
        reset();
        const result = await host.action(command, input(command));
        once();
        assert.equal(result.ok, role === "owner", role + " " + command);
        if (result.ok) {
          assert.ok(state.calls.includes("refresh"));
          assert.doesNotMatch(JSON.stringify(result), /private-marker/);
        } else assert.deepEqual(state.calls, []);
      }
    }
    reset();
    const response = await host.photo(new URLSearchParams({ id, v: "1" }));
    once();
    assert.equal(response.status, allowed.includes("recipes") ? 200 : 404);
    assert.match(response.headers.get("cache-control"), /private, no-store/);
    assert.deepEqual(state.calls, allowed.includes("recipes") ? ["listCards", "readPhoto"] : []);
  }
});

test("forged fields, hidden services and invalid direct requests stop before protected IO", async () => {
  const { host, state } = fixture();
  for (const key of ["actor", "role", "installationId", "enabledModules"]) {
    for (const command of Object.keys(payloads))
      assert.equal(
        (await host.action(command, input(command, { [key]: "owner" }))).ok,
        false,
        command,
      );
    for (const module of moduleIds)
      assert.equal(await host.page(module, { [key]: "owner" }, host.action), null);
    assert.equal((await host.photo(new URLSearchParams({ id, [key]: "owner" }))).status, 404);
  }
  for (const change of [
    { ...body, role: "owner" },
    { ...body, lines: [{ ...body.lines[0], actor: "101" }] },
  ])
    assert.equal((await host.action("recipe", input("recipe", { body: change }))).ok, false);
  for (const query of ["id=x&id=y", "id=x&v=invalid", "v=1", "id=x&v=1&v=2"])
    assert.equal((await host.photo(new URLSearchParams(query))).status, 404);
  for (const [module, query] of [
    ["inventory", { view: "catalog" }],
    ["inventory", { id: "ignored" }],
    ["purchasing", { view: "suppliers", id: "ignored" }],
    ["costing", { day: "2026-02-30" }],
    ["costing", { runs: "0" }],
    [
      "costing",
      {
        get id() {
          return assert.fail("read untrusted accessor");
        },
      },
    ],
  ])
    assert.equal(await host.page(module, query, host.action), null);
  assert.equal(await host.page("constructor", {}, host.action), null);
  assert.equal((await host.action("constructor", new FormData())).ok, false);
  assert.deepEqual(state.calls, []);
  const hidden = fixture(["overview", "production"]);
  for (const module of moduleIds.filter((m) => !["overview", "production"].includes(m))) {
    assert.equal(await hidden.host.page(module, {}, hidden.host.action), null);
    for (const command of moduleRegistry[module].commands)
      assert.equal((await hidden.host.action(command, input(command))).ok, false);
  }
  assert.equal((await hidden.host.photo([id])).status, 404);
  assert.deepEqual(hidden.state.calls, []);
  await hidden.host.page("overview", {}, hidden.host.action);
  assert.deepEqual(hidden.state.calls, ["metric:overview", "metric:production"]);
});

test("serialized workflow props retain recipe fields but exclude unknown columns, hidden balances and account IDs", async () => {
  const { host, recording } = fixture(["overview", "recipes"]);
  recording.listIngredients = () => [
    {
      id: "grain",
      name: "Grain",
      allergens: [],
      quantity: "private-marker",
      packages: "private-marker",
      suppliers: "private-marker",
      description: "private-marker",
    },
  ];
  const props = JSON.stringify((await host.page("recipes", {}, host.action)).props);
  assert.match(props, /Owner notes/);
  assert.doesNotMatch(props, /private-marker/);
  const stock = fixture();
  stock.recording.inventoryDetails = () => ({
    balances: [{ name: "Stock name", private: "private-marker" }],
    history: [{ reason: "Received", actor_id: "private-marker" }],
  });
  const inventory = JSON.stringify(
    (await stock.host.page("inventory", {}, stock.host.action)).props,
  );
  assert.match(inventory, /Received/);
  assert.doesNotMatch(inventory, /private-marker|actor_id/);
});
