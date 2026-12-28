import assert from "node:assert/strict";
import test from "node:test";
import { configureDashboard, withDashboard } from "@sabersams/culina-admin";
import {
  enabledModules,
  isExtension,
  isModule,
  moduleForCommand,
  moduleIds,
  modulePath,
  moduleRegistry,
  moduleStores,
  resolveModuleDependencies,
} from "@sabersams/culina-admin/registry";
import { configureBusinessDashboard, submitModule } from "@sabersams/culina-dashboard/server";
import { installationPlan } from "@sabersams/culina-db/installation";
import { parseBusinessSettings } from "../starter/lib/business-settings.ts";
import { storagePlan } from "../starter/lib/configuration.ts";
import { createStorage } from "../starter/lib/storage.ts";

// Independent compatibility fixture for the currently supported forms and dashboard paths.
const commands = {
  overview: [],
  inventory: [
    "ingredient",
    "movement",
    "unit",
    "barcode",
    "barcodeStatus",
    "start",
    "scan",
    "undo",
    "loose",
    "finish",
  ],
  purchasing: [
    "supplier",
    "supplierStatus",
    "link",
    "prefer",
    "order",
    "transition",
    "adjust",
    "receive",
  ],
  recipes: ["recipe"],
  costing: ["price"],
  production: ["batch"],
  catalog: ["draft", "publish", "withdraw"],
};
const roleModules = {
  owner: Object.keys(commands),
  manager: ["overview", "inventory", "purchasing", "recipes"],
  employee: ["overview", "recipes"],
};
const profile = {
  schemaVersion: 1,
  name: "Example",
  currency: "USD",
  timeZone: "UTC",
  category: "Breads",
  primaryLocationId: "prep",
  locations: [{ id: "prep", name: "Prep" }],
  website: { description: "Example menu" },
};
// Use the actual host adapters. Discovery and startup validation must never call a service.
const { services } = createStorage(
  { query: assert.fail, connect: assert.fail },
  {
    locationId: "prep",
    category: "Breads",
    stockName: "Prep",
    sizes: { 1: "Single", 2: "Pair" },
    navigation: ["home", "menu", "schedule"],
    plan: { modules: moduleIds },
  },
);
function compose(ids, adapters = services) {
  return configureBusinessDashboard(
    {
      name: profile.name,
      enabledModules: ids,
      roles: Object.keys(roleModules),
      basePath: "/kitchen",
    },
    adapters,
    assert.fail,
  );
}

test("registry, service keys, route segments and command ownership match the implemented dashboard", () => {
  assert.deepEqual(moduleIds, Object.keys(commands));
  assert.deepEqual(Object.keys(services).sort(), [...moduleIds].sort());
  assert.ok(Object.isFrozen(moduleRegistry) && Object.isFrozen(moduleIds));
  for (const id of moduleIds) {
    const entry = moduleRegistry[id];
    assert.ok(
      Object.isFrozen(entry) &&
        Object.isFrozen(entry.commands) &&
        Object.isFrozen(entry.dependencies),
    );
    assert.equal(modulePath(id), "/admin/" + id);
    assert.equal(modulePath(id, "/"), "/" + id);
    assert.deepEqual(entry.commands, commands[id]);
    for (const command of commands[id]) assert.equal(moduleForCommand(command), id);
    assert.equal(isExtension(id), ["costing", "production", "catalog"].includes(id));
  }
  assert.throws(() => moduleRegistry.production.dependencies.push("inventory"), TypeError);
  assert.throws(() => moduleRegistry.inventory.commands.push("batch"), TypeError);
});

test("invalid selections, prototype keys, getters and unimplemented commands are rejected", async () => {
  const bad = ["overview"];
  let getterCalls = 0;
  Object.defineProperty(bad, 1, {
    enumerable: true,
    get() {
      getterCalls++;
      return "recipes";
    },
  });
  for (const selection of [
    bad,
    Object.assign(Array(3), { 0: "overview", 2: "inventory" }),
    ["overview", "overview"],
    ["recipes"],
    ["overview", "constructor"],
    ["overview", "pos"],
    ["overview", "employee-scheduling"],
    null,
  ]) {
    assert.throws(() => enabledModules(selection));
    assert.throws(() => compose(selection));
    assert.throws(() => parseBusinessSettings({ ...profile, enabledModules: selection }));
  }
  assert.equal(getterCalls, 0);
  for (const key of [
    "__proto__",
    "constructor",
    "toString",
    "order-online",
    "payroll",
    null,
    {},
    ["overview"],
  ]) {
    assert.equal(isModule(key), false);
    assert.equal(isExtension(key), false);
    assert.equal(moduleForCommand(key), undefined);
    assert.throws(() => modulePath(key));
    const result = await submitModule({ verifiedIdentity: assert.fail }, null, key, new FormData());
    assert.equal(result.ok, false);
  }
});

test("all 64 screen selections agree with navigation, adapter validation and the independent database planner", () => {
  const optional = moduleIds.slice(1);
  for (let mask = 0; mask < 2 ** optional.length; mask++) {
    const ids = ["overview", ...optional.filter((_, i) => mask & (1 << i))];
    const settings = parseBusinessSettings({ ...profile, enabledModules: ids });
    const { config, routes, modules } = compose(ids);
    assert.deepEqual(modules, ids);
    assert.deepEqual(
      configureDashboard(config, routes, services).links,
      ids.map((id) => ({
        module: id,
        label: id[0].toUpperCase() + id.slice(1),
        href: "/kitchen/" + id,
      })),
    );
    const plan = storagePlan(settings);
    assert.deepEqual(plan.modules, ids);
    assert.deepEqual(new Set(moduleStores(ids)), new Set(installationPlan(plan).required));
  }
  const production = ["overview", "production"];
  assert.deepEqual(moduleStores(production), ["catalog", "costing", "production"]);
  assert.deepEqual(compose(production).modules, production);
  assert.deepEqual(moduleStores(["overview", "purchasing", "recipes"]), []);
});

test("dependency resolution checks every descriptor and orders shared transitive stores once", () => {
  const entries = Object.entries(moduleRegistry);
  const graph = (changes) =>
    entries.map(([id, descriptor]) => [id, { ...descriptor, ...changes[id] }]);
  const resolved = resolveModuleDependencies(
    graph({
      costing: { dependencies: ["catalog"] },
      production: { dependencies: ["costing"] },
      inventory: { dependencies: ["production", "catalog"] },
    }),
  );
  assert.deepEqual(resolved.production, ["catalog", "costing", "production"]);
  assert.deepEqual(resolved.inventory, resolved.production);
  assert.deepEqual(resolved.overview, []);
  assert.ok(Object.isFrozen(resolved) && Object.isFrozen(resolved.inventory));
  assert.deepEqual(moduleStores(["overview", "inventory"]), []);

  for (const [invalid, expected] of [
    [entries.filter(([id]) => id !== "catalog"), /Missing/],
    [[...entries, entries[0]], /duplicate/],
    [[...entries, ["payroll", moduleRegistry.inventory]], /Unknown/],
    [graph({ production: { dependencies: undefined } }), /Missing/],
    [graph({ production: { dependencies: ["catalog"] } }), /Missing/],
    [graph({ production: { dependencies: ["costing"] } }), /Missing/],
    [graph({ production: { dependencies: ["catalog", "catalog"] } }), /duplicate/],
    [graph({ production: { dependencies: ["toString"] } }), /Unknown/],
    [graph({ production: { dependencies: ["recipes"] } }), /Unknown/],
    [graph({ catalog: { dependencies: ["catalog"] } }), /Cyclic/],
    [
      graph({ catalog: { dependencies: ["costing"] }, costing: { dependencies: ["production"] } }),
      /Cyclic/,
    ],
    [graph({ catalog: { storage: "production" } }), /Incompatible/],
    [graph({ recipes: { initialize: "initializeModules" } }), /Incompatible/],
  ])
    assert.throws(() => resolveModuleDependencies(invalid), expected);
});

test("production backing stores confer no other screens, commands or public reads", async () => {
  const ids = ["overview", "production"];
  const { config, routes } = compose(ids);
  const host = {
    routes,
    verifiedIdentity: async () => ({ provider: "github", subject: "101" }),
    withInstallation: async (_, work) =>
      work({
        services,
        config,
        lookup: async () => ({ actorId: "101", role: "owner", active: true }),
        authorizeExtension: async () => true,
      }),
  };
  const links = await withDashboard(host, null, "production", "write", async (scope) =>
    scope.links.map((link) => link.module),
  );
  assert.deepEqual(links, ids);
  let reads = 0;
  const deny = () => {
    reads++;
    throw Error("Denied command read its input");
  };
  const input = new Proxy(new FormData(), { get: deny, has: deny });
  for (const id of moduleIds.filter((key) => !ids.includes(key))) {
    for (const op of ["read", "write"])
      assert.equal(await withDashboard(host, null, id, op, assert.fail), null);
    for (const command of commands[id])
      assert.equal((await submitModule(host, null, command, input)).ok, false, command);
  }
  assert.equal(reads, 0);
  const installation = createStorage(
    { query: assert.fail, connect: assert.fail },
    {
      locationId: "prep",
      category: "Breads",
      stockName: "Prep",
      sizes: { 1: "Single" },
      navigation: ["home", "menu", "schedule"],
      plan: storagePlan(parseBusinessSettings({ ...profile, enabledModules: ids })),
    },
  );
  assert.deepEqual(installation.pages, ["home"]);
  await assert.rejects(installation.services.overview.metrics("catalog"), /Unavailable metric/);
  assert.deepEqual(await installation.publicView(), { products: [], markets: [] });
});

test("registered option checks remain scoped to the enabled services", () => {
  for (const [id, invalid, pattern] of [
    ["inventory", { stockName: " " }, /stock label/],
    ["purchasing", { stockName: " " }, /stock label/],
    ["recipes", { categories: ["Breads", "Bowls"] }, /categories/],
    ["catalog", { sizes: { 0: "None" } }, /package sizes/],
    ["catalog", { prefix: "Bad" }, /product prefix/],
    ["production", { options: null }, /method/],
    ["costing", { quotes: null }, /method/],
  ]) {
    const adapters = { ...services, [id]: { ...services[id], ...invalid } };
    assert.throws(() => compose(["overview", id], adapters), pattern);
    assert.deepEqual(compose(["overview"], adapters).modules, ["overview"]);
  }
});

test("role limits and extension decisions still guard the registered service and its links", async () => {
  const { config, routes } = compose(moduleIds);
  for (const [role, visible] of Object.entries(roleModules)) {
    const host = {
      routes,
      verifiedIdentity: async () => ({ provider: "github", subject: "101" }),
      withInstallation: async (_, work) =>
        work({
          services,
          config,
          lookup: async () => ({ actorId: "101", role, active: true }),
          authorizeExtension: async (_actor, id) => {
            assert.ok(isExtension(id));
            return true;
          },
        }),
    };
    for (const id of moduleIds) {
      for (const op of ["read", "write"]) {
        const allowed =
          op === "read" ? visible.includes(id) : role === "owner" && id !== "overview";
        const access = await withDashboard(host, null, id, op, async ({ service, links }) => {
          assert.equal(service, services[id]);
          assert.deepEqual(
            links.map((link) => link.module),
            visible,
          );
          return true;
        });
        assert.equal(access, allowed ? true : null, role + " " + op + " " + id);
      }
    }
  }
});
