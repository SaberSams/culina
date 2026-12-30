import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  initialize,
  provision,
  initializeModules,
  migrateApplication,
} from "@sabersams/culina-db/migrations";
import {
  installationPlan,
  checkInstallation,
  InstallationError,
} from "@sabersams/culina-db/installation";
import { configureModules } from "@sabersams/culina-ui/modules";
import { createKitchen } from "@sabersams/culina-kitchen";
import { listingStore, product, market, review } from "@sabersams/culina-catalog/listings";
import { priceBook } from "@sabersams/culina-costing/prices";
import { production } from "@sabersams/culina-costing/production";

const actor = "123",
  locationId = "prep",
  schema = "ops";
const plan = (...keys) => ({ locationId, schema, modules: ["overview", ...keys] });
const full = plan("production");
const problem = (state) => (error) => error instanceof InstallationError && error.state === state;
const form = (values) => {
  const f = new FormData();
  for (const [key, value] of Object.entries(values)) f.set(key, value);
  return f;
};
async function fresh(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await initialize(db);
  await provision(db, { locationId, ownerGithubId: actor, locationName: "Test" });
  return db;
}

test("deferred provisioning reserves stock once without creating or later adding membership", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await initialize(db);
  const hold = { locationId, ownerGithubId: actor, locationName: "Test", deferOwner: true };
  assert.equal(await provision(db, hold), "created");
  await assert.rejects(provision(db, hold), /Conflicting/);
  await assert.rejects(provision(db, { ...hold, deferOwner: false }), /Conflicting/);
  assert.deepEqual((await db.query("SELECT location_id FROM culina_stock_location")).rows, [
    { location_id: locationId },
  ]);
  assert.deepEqual((await db.query("SELECT 1 FROM manager_accounts")).rows, []);
});

test("appending setup history preserves a previously bound owner and closes first claim", async (t) => {
  const db = await fresh(t);
  const sources = ["001_installation.sql", "002_owner_claim.sql"].map((name) => ({
    name,
    sql: readFileSync(new URL("../starter/scripts/setup/" + name, import.meta.url), "utf8"),
  }));
  const setup = { schema: "culina_setup", lockKey: [1129663561, 30], sources };
  await migrateApplication(db, { ...setup, sources: sources.slice(0, 1) });
  await db.query(
    `INSERT INTO culina_setup.installation
    (id,database_name,runtime_login,operator_login,initial_owner,stage)
    VALUES($1,current_database(),'runtime',current_user,$2,'ready')`,
    [randomUUID(), actor],
  );
  assert.deepEqual(await migrateApplication(db, setup), ["002_owner_claim.sql"]);
  assert.deepEqual(await migrateApplication(db, setup), []);
  assert.deepEqual(
    (await db.query("SELECT owner_pending,claim_id FROM culina_setup.installation")).rows,
    [{ owner_pending: false, claim_id: null }],
  );
  assert.deepEqual((await db.query("SELECT github_id,role,active FROM manager_accounts")).rows, [
    { github_id: actor, role: "owner", active: true },
  ]);
});

test("configuration distinguishes storage dependencies from module access", () => {
  assert.deepEqual(installationPlan(plan("purchasing", "recipes", "inventory")).required, []);
  assert.deepEqual(installationPlan(plan("costing")).required, ["costing"]);
  assert.deepEqual(installationPlan(full).required, ["catalog", "costing", "production"]);
  for (const patch of [
    { modules: [] },
    { modules: ["overview", "oops"] },
    { modules: ["overview", "overview"] },
    { modules: Object.assign(Array(3), { 0: "overview", 2: "production" }) },
    { locationId: "Other" },
    { extra: 1 },
    ...[undefined, "public", "information_schema", "pg_temp", "ops.x", 'a"b', "a".repeat(64)].map(
      (schema) => ({ schema }),
    ),
  ])
    assert.throws(() => installationPlan({ ...full, ...patch }));
  const destination = (key) => ({ label: key, href: "/" + key });
  const config = {
    admin: {
      name: "Example",
      roles: ["owner"],
      accent: "#151515",
      sidebar: "#ababab",
      features: ["recipes"],
      navigation: ["overview", "recipes"].map((area) => ({ area, ...destination(area) })),
    },
    extensions: { catalog: destination("catalog") },
  };
  const routes = { href: (key) => "/" + key, invalidate: assert.fail };
  const kitchen = createKitchen({
    categories: ["Main"],
    locationId,
    db: { sql: assert.fail, pool: assert.fail },
  });
  const services = {
    overview: { metrics: assert.fail },
    recipes: { kitchen, categories: ["Main"] },
    catalog: {
      kitchen,
      sizes: { 1: "Single" },
      prefix: "item-",
      store: listingStore(assert.fail, schema, locationId),
    },
  };
  const modules = configureModules(config, routes, services);
  assert.deepEqual(modules, ["overview", "recipes", "catalog"]);
  for (const patch of [
    { prefix: "Bad" },
    { sizes: {} },
    { sizes: { "01": "Pack" } },
    { sizes: { 1: " " } },
    { store: {} },
  ])
    assert.throws(() =>
      configureModules(config, routes, { ...services, catalog: { ...services.catalog, ...patch } }),
    );
  assert.throws(() =>
    configureModules(config, routes, {
      ...services,
      recipes: { kitchen, categories: ["Main", "Mix"] },
    }),
  );
  assert.throws(() => configureModules(config, routes, { ...services, overview: {} }));
});

test("core startup is read-only and missing optional storage is never auto-installed", async (t) => {
  const db = await fresh(t);
  const reader = {
    query: (sql, values) => {
      assert.match(sql, /^SELECT /);
      return db.query(sql, values);
    },
  };
  assert.deepEqual(await initializeModules(db, plan("inventory")), []);
  await checkInstallation(reader, { locationId, modules: ["overview", "inventory"] });
  await assert.rejects(checkInstallation(reader, full));
  await assert.rejects(initializeModules(db, { ...full, locationId: "other" }), /primary location/);
  assert.equal((await db.query("SELECT to_regnamespace('ops') AS value")).rows[0].value, null);
  assert.deepEqual(await initializeModules(db, full), [
    "catalog-001",
    "costing-001",
    "production-001",
  ]);
  await checkInstallation(reader, full);
  assert.deepEqual(await initializeModules(db, full), []);
  assert.equal(await initialize(db), "unchanged");
  await db.exec(`CREATE ROLE runtime_reader;
 GRANT USAGE ON SCHEMA public,ops TO runtime_reader;
 GRANT SELECT ON public.culina_schema_migrations,public.locations,public.culina_stock_location TO runtime_reader;
 GRANT SELECT ON ALL TABLES IN SCHEMA ops TO runtime_reader;
 SET ROLE runtime_reader`);
  try {
    await checkInstallation(reader, full);
    await assert.rejects(db.exec("CREATE TABLE ops.denied(id int)"), /permission denied/);
  } finally {
    await db.exec("RESET ROLE");
  }
  assert.deepEqual(await initializeModules(db, full), []);
  await db.exec(
    "UPDATE public.culina_schema_migrations SET checksum='altered' WHERE version='002'",
  );
  await assert.rejects(checkInstallation(reader, full), problem("drifted"));
  await assert.rejects(initializeModules(db, full), /history/);
});

test("startup distinguishes incomplete and newer ledgers without changing the installation", async (t) => {
  const db = await fresh(t);
  await initializeModules(db, plan("catalog"));
  await assert.rejects(checkInstallation(db, full), problem("partial"));
  await initializeModules(db, full);
  await db.exec(
    "INSERT INTO ops.culina_modules(module,version,checksum) VALUES ('catalog',2,'future')",
  );
  await assert.rejects(checkInstallation(db, full), problem("incompatible"));
  await db.exec(
    "INSERT INTO culina_schema_migrations(version,checksum,origin) VALUES ('004','future','fresh')",
  );
  await assert.rejects(checkInstallation(db, plan()), problem("incompatible"));
  assert.equal((await db.query("SELECT version FROM culina_schema_migrations")).rows.length, 4);
});

test("partial upgrades preserve data and run catalog, pricing and production adapters", async (t) => {
  const db = await fresh(t);
  const run = async (sql, args) => (await db.query(sql, args)).rows;
  const listings = listingStore(run, schema, locationId);
  assert.deepEqual(await initializeModules(db, plan("catalog")), ["catalog-001"]);
  const marketId = await listings.save(
    actor,
    "market",
    market(
      form({ name: "Fair", date: "2027-01-10", start: "09:00", end: "12:00", address: "Main" }),
    ),
  );
  await assert.rejects(checkInstallation(db, full), /Missing module/);
  assert.deepEqual(await initializeModules(db, full), ["costing-001", "production-001"]);
  assert.deepEqual(await initializeModules(db, plan("catalog")), []);
  await checkInstallation(db, full);
  assert.equal((await listings.list())[0].id, marketId);
  const body = {
    category: "Main",
    name: "Sample",
    yield: "2 pieces",
    steps: ["Mix"],
    lines: [{ ingredientId: "flour", recipeId: "", label: "Flour", amount: "100 g", stage: "" }],
  };
  await db.exec(
    "INSERT INTO public.ingredient_catalog(id,name,unit,unit_dimension,preferred_unit) VALUES ('flour','Flour','g','mass','g')",
  );
  await db.query("INSERT INTO public.recipe_cards(id,body) VALUES ('base',$1)", [
    JSON.stringify(body),
  ]);
  const draft = product(
    form({ name: "Pair", description: "Test", category: "Main", recipe: "base", price2: "5" }),
    { 2: "Pair" },
    "item-",
  );
  const productId = await listings.save(actor, "product", draft);
  await listings.change(
    actor,
    productId,
    1,
    review(draft, { cards: [{ id: "base", archived: false }], stock: [] }),
  );
  assert.equal((await listings.list(true))[0].visible, true);
  const prices = priceBook(run, schema);
  await prices.record(
    actor,
    form({
      id: randomUUID(),
      ingredient: "flour",
      date: "2020-01-01",
      quantity: "1",
      unit: "kg",
      dollars: "4",
      source: "Test",
    }),
  );
  assert.equal((await prices.history()).length, 1);
  const batches = production(run, schema, [2]);
  const id = randomUUID();
  await batches.create(
    actor,
    form({
      id,
      market: marketId,
      product: productId,
      marketRevision: 1,
      productRevision: 2,
      cardRevision: 1,
      pack2: 1,
      perBatch: 2,
      samples: 0,
    }),
  );
  const [saved] = await batches.list();
  assert.equal(saved.state, "planned");
  assert.equal(saved.plan.costing.cents, 40);
  await batches.advance(actor, form({ id, intent: "pack", prepared: 2, pack2: 1, loose: 0 }));
  await batches.advance(
    actor,
    form({ id, intent: "close", pack2: 1, sampled: 0, wasted: 0, remaining: 0 }),
  );
  assert.deepEqual(await initializeModules(db, full), []);
  assert.equal((await batches.list())[0].state, "closed");

  // Replan a serving-based revision without repricing the closed batch.
  await db.query("UPDATE public.recipe_cards SET body=$1,revision=2 WHERE id='base'", [
    JSON.stringify({
      ...body,
      yield: "4 servings",
      lines: [{ ...body.lines[0], amount: "10 g", stage: "serving" }],
    }),
  ]);
  const nextId = randomUUID();
  await batches.create(
    actor,
    form({
      id: nextId,
      market: marketId,
      product: productId,
      marketRevision: 1,
      productRevision: 2,
      cardRevision: 2,
      pack2: 3,
      perBatch: 4,
      samples: 0,
    }),
  );
  const plans = await batches.list();
  const revised = plans.find((row) => row.id === nextId).plan;
  // Six requested pieces require two full runs, or 80 g at $4 per kilogram.
  assert.deepEqual([revised.runs, revised.costing.perPiece, revised.costing.cents], [2, 8, 32]);
  assert.deepEqual(plans.find((row) => row.id === id).plan.costing, saved.plan.costing);
});

test("ownership, ledger and drift checks prevent partial upgrades", async (t) => {
  const db = await fresh(t);
  await db.exec("CREATE SCHEMA legacy; CREATE TABLE legacy.listings(id int)");
  await assert.rejects(initializeModules(db, { ...full, schema: "legacy" }));
  await initializeModules(db, plan("costing"));
  await db.exec("ALTER TABLE ops.ingredient_prices DROP COLUMN source");
  await assert.rejects(initializeModules(db, full), /schema drift/);
  assert.equal((await db.query("SELECT to_regclass('ops.listings') AS value")).rows[0].value, null);
  assert.deepEqual((await db.query("SELECT module FROM ops.culina_modules")).rows, [
    { module: "costing" },
  ]);
  await assert.rejects(checkInstallation(db, plan("costing")), /source/);
  await db.exec("UPDATE ops.culina_modules SET checksum='wrong'");
  await assert.rejects(initializeModules(db, full), /history/);
  await assert.rejects(checkInstallation(db, full), problem("drifted"));
});
