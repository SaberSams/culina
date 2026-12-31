import { legacyConfiguration } from "./fixtures/legacy-configuration.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { createNextDashboardHost } from "../lib/dashboard/server.ts";
import { createStorage } from "../lib/storage.ts";
import { publicConfig } from "../lib/config.ts";
import { PGlite } from "@electric-sql/pglite";
import { initialize, initializeModules, provision } from "../lib/db/migrations.ts";
import { checkInstallation } from "../lib/db/installation.ts";
import { installPlatform, migrateConfiguration } from "../scripts/configuration.ts";
import {
  ConfigurationConflict,
  editConfiguration,
  readConfiguration,
  storagePlan,
} from "../lib/configuration.ts";

const runtime = "config_runtime";
const init = { kind: "init", ownerActorId: "101" };
const upgrade = { kind: "upgrade", importSettings: false };
const legacy = { kind: "upgrade", importSettings: true };
const owner = { provider: "account", subject: "101" };
const editor = (db, actor = owner, invalidate = assert.fail) => ({
  db,
  verifySession: async () => actor,
  invalidate,
});
const rows = async (db, sql) => (await db.query(sql)).rows;
const audit = (db) => rows(db, "SELECT * FROM culina_config.configuration_audit ORDER BY revision");

// Isolate the legacy allowlist from the developer's actual deployment.
function preferences(t) {
  const fixture = {
    APP_ORIGIN: "https://mill.example.test",
    BUSINESS_NAME: "Fictional Mill",
    BUSINESS_DESCRIPTION: "Market mornings",
    BUSINESS_ACCENT: "#225566",
    BUSINESS_TIME_ZONE: "UTC",
    BUSINESS_CURRENCY: "USD",
    STOCK_LOCATION: "mill",
    STOCK_NAME: "Mill kitchen",
    RECIPE_CATEGORY: "Breads",
    CULINA_DEV_ACCENT: "#abcdef",
    GITHUB_CLIENT_SECRET: "synthetic-private",
    SESSION_KEY: "synthetic-private",
    DATABASE_URL: "synthetic-private",
    MIGRATION_DATABASE_URL: "synthetic-private",
    OWNER_GITHUB_ID: "synthetic-private",
  };
  const before = { ...process.env };
  Object.assign(process.env, fixture);
  t.after(() => {
    for (const key of Object.keys(fixture)) {
      if (before[key] === undefined) delete process.env[key];
      else process.env[key] = before[key];
    }
  });
}
async function database(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec("CREATE ROLE config_runtime LOGIN");
  return db;
}

test("fresh setup imports once, excludes secrets and overrides, and keeps startup read-only", async (t) => {
  preferences(t);
  const db = await database(t);
  await installPlatform(db, runtime, init);
  const initial = await readConfiguration(db);
  assert.equal(initial.revision, 1);
  assert.equal(initial.settings.name, "Fictional Mill");
  assert.equal(initial.settings.theme.accent, "#225566");
  assert.equal(initial.settings.enabledModules.length, 7);
  const history = await audit(db);
  assert.equal(history.length, 1);
  assert.equal(history[0].event, "import");
  assert.equal(history[0].actor, (await rows(db, "SELECT current_user AS actor"))[0].actor);
  assert.deepEqual(history[0].snapshot, initial.settings);
  assert.doesNotMatch(JSON.stringify(history), /synthetic-private|abcdef/);
  process.env.BUSINESS_CURRENCY = "unsupported";
  process.env.STOCK_LOCATION = "changed";
  for (const mode of [init, upgrade, legacy]) await installPlatform(db, runtime, mode);
  assert.deepEqual(await audit(db), history);
  await assert.rejects(
    installPlatform(db, runtime, { ...init, ownerActorId: "202" }),
    /Conflicting/,
  );
  await db.exec("SET ROLE config_runtime");
  assert.deepEqual(
    await readConfiguration({
      query(sql, values) {
        assert.match(sql, /^SELECT /);
        return db.query(sql, values);
      },
    }),
    initial,
  );
  for (const sql of [
    "DELETE FROM culina_config.configuration_audit",
    "UPDATE culina_config.configuration_audit SET snapshot='{}'",
    "UPDATE culina_config.schema_migrations SET checksum='bad'",
    "DELETE FROM culina_config.module_activation",
    "CREATE TABLE culina_config.rogue(id int)",
  ])
    await assert.rejects(db.exec(sql), /permission denied/);
});

async function operationalState(db) {
  return Promise.all(
    [
      "culina_schema_migrations",
      "manager_accounts",
      "locations",
      "culina_stock_location",
      "inventory_balances",
      "inventory_transactions",
      "recipe_cards",
      "operations.culina_modules",
      "operations.listings",
      "operations.ingredient_prices",
      "operations.production",
    ].map((table) => rows(db, "SELECT * FROM " + table + " ORDER BY 1")),
  );
}

test("pre-settings installation requires explicit import, rolls back interruption and retains operations", async (t) => {
  preferences(t);
  const db = await database(t);
  await initialize(db, { kind: "fresh", runtimeRole: runtime });
  await provision(db, { ownerActorId: "101", locationId: "mill", locationName: "Original" });
  await initializeModules(db, {
    schema: "operations",
    locationId: "mill",
    modules: ["overview", "production"],
  });
  await db.exec(`
    INSERT INTO ingredient_catalog(id,name,unit,unit_dimension,preferred_unit) VALUES ('flour','Flour','g','mass','g');
    INSERT INTO inventory_balances(ingredient_id,location_id,quantity) VALUES ('flour','mill',20);
    INSERT INTO inventory_transactions(ingredient_id,location_id,actor_id,kind,quantity_delta,quantity_after,reason)
      VALUES ('flour','mill','101','receive',20,20,'Opening stock');
    INSERT INTO recipe_cards(id,body) VALUES ('batch','{"name":"Batch","category":"Breads","lines":[{"amount":"20 g"}]}');
    INSERT INTO operations.listings(id,kind,draft,approval,visible,updated_by)
      VALUES (gen_random_uuid(),'market','{"name":"Market"}','{"reviewed":true}',true,'101'),
             (gen_random_uuid(),'product','{"product":{"recipeId":"batch"}}',NULL,false,'101');
    INSERT INTO operations.production(id,market_id,product_id,plan,state,completed_by,completed_at,created_by)
      SELECT gen_random_uuid(),m.id,p.id,'{"costing":{"cents":65}}','cancelled','101',now(),'101'
      FROM operations.listings m,operations.listings p WHERE m.kind='market' AND p.kind='product';
    INSERT INTO operations.ingredient_prices(id,ingredient_id,effective,quantity,unit,dollars,source,recorded_by)
      VALUES (gen_random_uuid(),'flour','2031-03-01',1,'kg',3.25,'Invoice','101');`);
  const before = await operationalState(db);
  await assert.rejects(installPlatform(db, runtime, upgrade), /Explicit/);
  process.env.STOCK_LOCATION = "other";
  await assert.rejects(installPlatform(db, runtime, legacy), /primary location/);
  process.env.STOCK_LOCATION = "mill";
  const interrupted = {
    transaction: (work) =>
      db.transaction(async (tx) => {
        await work(tx);
        assert.equal((await audit(tx)).length, 1);
        throw Error("interrupted before commit");
      }),
  };
  await assert.rejects(installPlatform(interrupted, runtime, legacy), /interrupted/);
  assert.deepEqual(await rows(db, "SELECT to_regnamespace('culina_config') AS id"), [{ id: null }]);
  assert.deepEqual(await operationalState(db), before);
  await installPlatform(db, runtime, legacy);
  const { settings } = await readConfiguration(db);
  const next = { ...settings, name: "Owner choice", enabledModules: ["overview", "recipes"] };
  await editConfiguration(
    editor(db, owner, () => {}),
    1,
    next,
  );
  const history = await audit(db);
  process.env.BUSINESS_NAME = "Do not restore";
  for (const mode of [legacy, upgrade]) await installPlatform(db, runtime, mode);
  assert.deepEqual(await readConfiguration(db), { revision: 2, settings: next });
  assert.deepEqual(await audit(db), history);
  assert.deepEqual(await operationalState(db), before);

  const hidden = { ...next, enabledModules: ["overview", "production"] };
  const restored = { ...next, enabledModules: settings.enabledModules };
  const refreshed = [];
  const adapter = editor(db, owner, async () => refreshed.push(await readConfiguration(db)));
  await db.exec("SET ROLE config_runtime");
  await editConfiguration(adapter, 2, hidden);
  assert.deepEqual(
    await rows(
      db,
      "SELECT module FROM culina_config.module_activation WHERE enabled ORDER BY module",
    ),
    [{ module: "overview" }, { module: "production" }],
  );
  await checkInstallation(db, storagePlan(hidden));
  await assert.rejects(editConfiguration(adapter, 2, restored), ConfigurationConflict);
  await editConfiguration(adapter, 3, restored);
  await db.exec("RESET ROLE");
  assert.deepEqual(refreshed, [
    { revision: 3, settings: hidden },
    { revision: 4, settings: restored },
  ]);
  assert.deepEqual(
    (await audit(db)).map((row) => row.snapshot),
    [settings, next, hidden, restored],
  );
  assert.deepEqual(await operationalState(db), before);
});

test("edits reject incompatible current and proposed stores, including hidden dependencies", async (t) => {
  preferences(t);
  const db = await database(t);
  await installPlatform(db, runtime, init);
  const { settings } = await readConfiguration(db);
  const minimal = { ...settings, enabledModules: ["overview"] };
  const production = { ...settings, enabledModules: ["overview", "production"] };
  let refreshes = 0;
  const edit = editor(db, owner, () => refreshes++);
  const original = await audit(db);
  // An edit cannot hide a broken store, even if the proposed profile needs only core.
  await db.exec("ALTER TABLE operations.ingredient_prices RENAME COLUMN source TO missing");
  await assert.rejects(editConfiguration(edit, 1, minimal), /source/);
  assert.deepEqual(await audit(db), original);
  assert.equal(refreshes, 0);
  await db.exec("ALTER TABLE operations.ingredient_prices RENAME COLUMN missing TO source");
  await editConfiguration(edit, 1, minimal);
  const before = await audit(db);
  for (const [damage, error] of [
    ["DELETE FROM operations.culina_modules WHERE module='catalog'", /dependency/],
    ["DELETE FROM operations.culina_modules WHERE module='costing'", /dependency/],
    ["DELETE FROM operations.culina_modules WHERE module='production'", /Missing module/],
    ["UPDATE operations.culina_modules SET checksum='bad' WHERE module='costing'", /history/],
    [
      "ALTER TABLE operations.listings ALTER COLUMN updated_at TYPE text USING updated_at::text",
      /Incompatible/,
    ],
    ["ALTER TABLE operations.ingredient_prices DROP COLUMN source", /source/],
    ["ALTER TABLE operations.production DROP COLUMN plan", /plan/],
    ["ALTER SCHEMA operations RENAME TO unavailable", /does not exist/],
  ]) {
    await db.transaction(async (tx) => {
      await tx.exec(damage);
      await tx.exec("SET LOCAL ROLE config_runtime");
      const scoped = { transaction: (work) => work(tx) };
      await assert.rejects(editConfiguration({ ...edit, db: scoped }, 2, production), error);
      await tx.rollback();
    });
    assert.equal(refreshes, 1);
    assert.deepEqual(await readConfiguration(db), { revision: 2, settings: minimal });
    assert.deepEqual(await audit(db), before);
  }
});

test("configuration migration composes with the original adoption path without provisioning", async (t) => {
  preferences(t);
  const db = await database(t);
  await db.exec(readFileSync("lib/db/sql/baseline.sql", "utf8"));
  await db.exec(`INSERT INTO manager_accounts(github_id,role) VALUES ('909','owner');
    INSERT INTO locations(id,name) VALUES ('mill','Original'),('other','Historical');
    INSERT INTO ingredient_catalog(id,name,unit,unit_dimension,preferred_unit) VALUES ('oats','Oats','g','mass','g');
    INSERT INTO inventory_balances(ingredient_id,location_id,quantity) VALUES ('oats','other',7)`);
  const adoption = { kind: "adopt", locationId: "mill", prepare: async () => {} };
  await initialize(db, adoption);
  const balances = await rows(db, "SELECT * FROM inventory_balances");
  for (const mode of [legacy, upgrade]) {
    await db.transaction((tx) => migrateConfiguration(tx, mode));
    assert.equal(await initialize(db, adoption), "unchanged");
  }
  assert.equal((await audit(db)).length, 1);
  assert.deepEqual(await rows(db, "SELECT github_id FROM manager_accounts"), [
    { github_id: "909" },
  ]);
  assert.deepEqual(await rows(db, "SELECT * FROM inventory_balances"), balances);
  assert.deepEqual(await rows(db, "SELECT DISTINCT origin FROM culina_schema_migrations"), [
    { origin: "adopt" },
  ]);
});

test("only a verified, active local owner can edit a valid profile at the expected revision", async (t) => {
  preferences(t);
  const a = await database(t);
  await installPlatform(a, runtime, init);
  const b = await database(t);
  process.env.BUSINESS_NAME = "Fictional Stand";
  await installPlatform(b, runtime, { ...init, ownerActorId: "202" });
  await a.exec(`INSERT INTO manager_accounts(github_id,role,active) VALUES
    ('303','owner',false),('404','manager',true),('505','employee',true)`);
  const initial = await readConfiguration(a);
  const other = await readConfiguration(b);
  const history = await audit(b);
  const next = { ...initial.settings, name: "New name", enabledModules: ["overview", "inventory"] };
  let refreshes = 0;
  const refresh = () => {
    refreshes++;
  };
  for (const actor of [
    null,
    { provider: "example", subject: "101" },
    ...["invalid", "202", "303", "404", "505"].map((subject) => ({
      ...owner,
      subject,
      role: "owner",
    })),
  ]) {
    await assert.rejects(editConfiguration(editor(a, actor, refresh), 1, next), /Owner/);
  }
  await assert.rejects(editConfiguration(editor(b, owner, refresh), 1, next), /Owner/);
  for (const rev of [undefined, null, 0, -1, 1.5, "1", NaN, Infinity, Number.MAX_SAFE_INTEGER])
    await assert.rejects(editConfiguration(editor(a, owner, refresh), rev, next), /revision/);
  for (const patch of [
    { schemaVersion: 2 },
    { currency: "GBP" },
    { role: "owner" },
    { SESSION_KEY: "synthetic-private" },
    { enabledModules: ["overview", "unknown"] },
    { primaryLocationId: "other", locations: [{ id: "other", name: "Other" }] },
  ])
    await assert.rejects(editConfiguration(editor(a, owner, refresh), 1, { ...next, ...patch }));
  assert.equal(refreshes, 0);
  assert.deepEqual(await readConfiguration(a), initial);
  await a.exec("SET ROLE config_runtime");
  assert.deepEqual(await editConfiguration(editor(a, owner, refresh), 1, next), {
    revision: 2,
    refreshed: true,
  });
  await assert.rejects(
    editConfiguration(editor(a, owner, refresh), 1, initial.settings),
    ConfigurationConflict,
  );
  assert.equal(refreshes, 1);
  await a.exec("RESET ROLE");
  assert.deepEqual(await readConfiguration(a), { revision: 2, settings: next });
  const changes = await audit(a);
  assert.equal(changes.length, 2);
  assert.equal(changes[1].actor, "101");
  assert.equal(changes[1].event, "edit");
  assert.deepEqual(changes[1].snapshot, next);
  assert.deepEqual(changes[0].snapshot, initial.settings);
  assert.deepEqual(await readConfiguration(b), other);
  assert.deepEqual(await audit(b), history);
});

test("failures roll back head, activation and audit together, refresh runs only after commit", async (t) => {
  preferences(t);
  const db = await database(t);
  await installPlatform(db, runtime, init);
  const initial = await readConfiguration(db);
  const before = await audit(db);
  const next = { ...initial.settings, enabledModules: ["overview"] };
  const changes = [];
  const refresh = async () => {
    changes.push(await readConfiguration(db));
    throw Error("cache unavailable");
  };
  await db.exec(
    "ALTER TABLE culina_config.configuration_audit ADD CONSTRAINT fail_edit CHECK(revision=1)",
  );
  await assert.rejects(editConfiguration(editor(db, owner, refresh), 1, next), /fail_edit/);
  await db.exec("ALTER TABLE culina_config.configuration_audit DROP CONSTRAINT fail_edit");
  // A deferred constraint can reject COMMIT after all three statements succeeded.
  await db.exec(`CREATE FUNCTION reject_commit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'commit failed'; END $$;
    CREATE CONSTRAINT TRIGGER reject_edit AFTER INSERT ON culina_config.configuration_audit
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_commit()`);
  await assert.rejects(editConfiguration(editor(db, owner, refresh), 1, next), /commit failed/);
  await db.exec("DROP TRIGGER reject_edit ON culina_config.configuration_audit");
  // A broken activation writer must be detected before the audit and head can commit.
  await db.exec(`CREATE FUNCTION wrong_flag() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN NEW.enabled := true; RETURN NEW; END $$;
    CREATE TRIGGER wrong_flag BEFORE UPDATE ON culina_config.module_activation
      FOR EACH ROW WHEN (NEW.module='catalog') EXECUTE FUNCTION wrong_flag()`);
  await assert.rejects(editConfiguration(editor(db, owner, refresh), 1, next), /activation/);
  await db.exec("DROP TRIGGER wrong_flag ON culina_config.module_activation");
  await db.exec(`CREATE FUNCTION wrong_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN NEW.snapshot := NEW.snapshot || '{"name":"Unexpected"}'; RETURN NEW; END $$;
    CREATE TRIGGER wrong_snapshot BEFORE INSERT ON culina_config.configuration_audit
      FOR EACH ROW EXECUTE FUNCTION wrong_snapshot()`);
  await assert.rejects(editConfiguration(editor(db, owner, refresh), 1, next), /snapshot/);
  await db.exec("DROP TRIGGER wrong_snapshot ON culina_config.configuration_audit");
  assert.deepEqual(changes, []);
  assert.deepEqual(await readConfiguration(db), initial);
  assert.deepEqual(await audit(db), before);
  assert.deepEqual(await editConfiguration(editor(db, owner, refresh), 1, next), {
    revision: 2,
    refreshed: false,
  });
  assert.deepEqual(changes, [{ revision: 2, settings: next }]);
  assert.equal((await audit(db)).length, 2);
});

test("corruption and incompatible history block reads, edits and operator retries without reseeding", async (t) => {
  preferences(t);
  const db = await database(t);
  await installPlatform(db, runtime, init);
  const initial = await readConfiguration(db);
  for (const mutation of [
    "UPDATE culina_config.schema_migrations SET checksum='bad'",
    "DELETE FROM culina_config.module_activation WHERE module='recipes'",
    "INSERT INTO culina_config.module_activation VALUES ('unregistered',false,2)",
    "UPDATE culina_config.module_activation SET revision=2 WHERE module='production'",
    "ALTER TABLE culina_config.module_activation DROP CONSTRAINT module_activation_pkey; INSERT INTO culina_config.module_activation VALUES ('catalog',true,1)",
    "UPDATE culina_config.module_activation SET enabled=false WHERE module='recipes'",
    "UPDATE culina_config.configuration_audit SET snapshot=snapshot-'name'",
    "UPDATE culina_config.configuration_audit SET snapshot=snapshot-'enabledModules'",
    `UPDATE culina_config.configuration_audit SET snapshot=snapshot||'{"enabledModules":["overview","production","production"]}'`,
    "UPDATE culina_config.configuration_audit SET snapshot=snapshot||'{\"schemaVersion\":2}'",
    "UPDATE culina_config.configuration_audit SET snapshot=snapshot||'{\"schemaVersion\":0}'",
    'UPDATE culina_config.configuration_audit SET snapshot=snapshot||\'{"currency":"EUR"}\'',
    "DELETE FROM culina_config.module_activation; DELETE FROM culina_config.business_settings; DELETE FROM culina_config.configuration_audit",
  ]) {
    await db.transaction(async (tx) => {
      await tx.exec(mutation);
      await assert.rejects(readConfiguration(tx));
      const scoped = { transaction: (work) => work(tx) };
      await assert.rejects(editConfiguration(editor(scoped), 1, initial.settings));
      await assert.rejects(migrateConfiguration(tx, legacy));
      await tx.rollback();
    });
    assert.deepEqual(await readConfiguration(db), initial);
  }
});

test("two installations keep public approvals, recipe cards and batch references isolated across activation changes", async (t) => {
  preferences(t);
  delete process.env.CULINA_DEV_ACCENT;
  const form = (values) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(values)) data.set(key, value);
    return data;
  };
  async function install(name, subject) {
    process.env.BUSINESS_NAME = name;
    const db = await database(t);
    await installPlatform(db, runtime, { kind: "init", ownerActorId: subject });
    const user = { provider: "account", subject },
      initial = await readConfiguration(db);
    async function request(identity = user) {
      const { settings } = await readConfiguration(db);
      const origin = "https://" + name.toLowerCase() + ".example.test";
      const store = createStorage(db, { ...publicConfig(settings), origin });
      const host = createNextDashboardHost({
        origin,
        settings: store.config.settings,
        services: store.services,
        lookup: store.lookup,
        authorizeExtension: async () => true,
        verifySession: async () => identity,
        requestOrigin: async () => origin,
        revalidatePath: async () => {},
      });
      return { ...store, host };
    }
    const activate = (revision, changes) =>
      editConfiguration(
        editor(db, user, () => {}),
        revision,
        { ...initial.settings, ...changes },
      );
    await db.exec(
      "INSERT INTO ingredient_catalog(id,name,unit,unit_dimension,preferred_unit) VALUES ('grain','Grain','g','mass','g')",
    );
    await db.query("INSERT INTO recipe_cards(id,body) VALUES ('base',$1)", [
      JSON.stringify({
        name: name + " base",
        category: "Breads",
        yield: "2 pieces",
        portion: "1",
        equipment: "Bowl",
        prep: "",
        cook: "",
        method: "Mix",
        storage: "",
        notes: "Private recipe",
        allergenNote: "",
        steps: ["Mix"],
        lines: [
          { ingredientId: "grain", recipeId: "", label: "Grain", amount: "100 g", stage: "" },
        ],
      }),
    ]);
    const { host, publicView } = await request();
    async function submit(command, values) {
      const result = await host.action(command, form(values));
      assert.equal(result.ok, true, command + " " + result.message);
      return result;
    }
    await submit("price", {
      id: randomUUID(),
      ingredient: "grain",
      date: "2020-01-01",
      quantity: 1,
      unit: "kg",
      dollars: "4",
      source: "Private invoice",
    });
    const product = await submit("draft", {
      kind: "product",
      recipe: "base",
      category: "Breads",
      name: name + " rolls",
      description: "Fresh rolls",
      price1: "6",
    });
    const market = await submit("draft", {
      kind: "market",
      name: name + " fair",
      address: "Square",
      date: "2099-04-20",
      start: "08:00",
      end: "11:00",
    });
    assert.deepEqual(await publicView(), { products: [], markets: [] });
    for (const { id } of [product, market]) await submit("publish", { id, revision: 1 });
    const view = await publicView();
    assert.deepEqual(
      view.products.map((p) => p.name),
      [name + " rolls"],
    );
    assert.deepEqual(
      view.markets.map((m) => m.name),
      [name + " fair"],
    );
    assert.doesNotMatch(JSON.stringify(view), /recipeId|Private|approval|updated_by/);
    return { db, user, request, activate, product, market, submit, view };
  }
  const a = await install("North", "101"),
    b = await install("South", "202");
  for (const [local, foreign] of [
    [a, b],
    [b, a],
  ]) {
    const { host } = await local.request(foreign.user);
    assert.equal(await host.canEnter(), false);
    assert.equal(await host.page("recipes", {}, host.action), null);
    assert.equal(
      (await host.action("withdraw", form({ id: local.market.id, revision: 2 }))).ok,
      false,
    );
  }
  const south = await operationalState(b.db);
  await a.submit("withdraw", { id: a.market.id, revision: 2 });
  const stale = form({ id: a.product.id, revision: 2 });
  const before = await operationalState(a.db);
  await a.activate(1, { enabledModules: ["overview", "production"] });
  const { host, publicView, pages } = await a.request();
  assert.deepEqual(pages, ["home"]);
  assert.deepEqual(await publicView(), { products: [], markets: [] });
  assert.equal((await host.action("withdraw", stale)).ok, false);
  for (const key of ["catalog", "costing"])
    assert.equal(await host.page(key, {}, host.action), null);
  assert.deepEqual(await operationalState(a.db), before);
  const result = await host.action(
    "batch",
    form({
      id: randomUUID(),
      intent: "plan",
      product: a.product.id,
      market: a.market.id,
      productRevision: 2,
      marketRevision: 3,
      cardRevision: 1,
      perBatch: 2,
      samples: 0,
      pack1: 2,
    }),
  );
  assert.equal(result.ok, true);
  const production = await rows(
    a.db,
    "SELECT market_id,product_id,plan FROM operations.production",
  );
  assert.equal(production[0].market_id, a.market.id);
  assert.equal(production[0].product_id, a.product.id);
  assert.equal(production[0].plan.costing.cents, 40);
  const page = await host.page("production", {}, host.action);
  assert.match(renderToStaticMarkup(page), /North rolls/);
  assert.doesNotMatch(JSON.stringify(page.props), /Private|South|costing|\/admin\/catalog/);
  await a.activate(2, {});
  assert.deepEqual(await (await a.request()).publicView(), {
    products: a.view.products,
    markets: [],
  });
  assert.deepEqual(
    await rows(a.db, "SELECT market_id,product_id,plan FROM operations.production"),
    production,
  );
  await a.activate(3, { navigation: ["home", "schedule"] });
  const restricted = await a.request();
  assert.deepEqual(restricted.pages, ["home", "schedule"]);
  assert.deepEqual(await restricted.publicView("menu"), { products: [], markets: [] });
  assert.deepEqual(await (await b.request()).publicView(), b.view);
  assert.deepEqual(await operationalState(b.db), south);
});

test("owner forms reject untrusted claims and serialize audited account revisions", async (t) => {
  preferences(t);
  const db = await database(t);
  await installPlatform(db, runtime, init);
  const { ownerContext } = await import("../lib/owner.ts");
  const context = {
    db,
    origin: "https://a.test",
    key: Buffer.alloc(32),
    verifySession: async () => owner,
    lookup: async () => ({ role: "owner", active: true, actorId: "101" }),
    invalidate: async () => {},
  };
  for (const account of [
    null,
    { role: "manager", active: true },
    { role: "employee", active: true },
    { role: "owner", active: false },
    { role: "owner", active: true, actorId: "102" },
  ]) {
    assert.equal(
      await ownerContext({
        ...context,
        db: { transaction: assert.fail },
        lookup: async () => account && { actorId: "101", ...account },
      }),
      null,
    );
  }
  await db.exec("SET ROLE config_runtime");
  const editor = await ownerContext(context);
  const form = (kind, version, fields) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({
      kind,
      revision: String(version),
      proof: editor.sign(kind, version, kind === "access" ? fields.target : ""),
      confirm: "yes",
      ...fields,
    }))
      f.set(k, v);
    return f;
  };
  const change = (revision, target, targetRole, status = "active") =>
    form("access", revision, { target, targetRole, status });
  assert.equal((await editor.read()).accessRevision, 0);
  assert.equal(await editor.save(change(0, "101", "manager")), "last");
  assert.equal(await editor.save(change(0, "101", "owner", "inactive")), "last");
  await db.exec(
    "RESET ROLE; INSERT INTO culina_config.neon_accounts VALUES ('101','https://test.example/db/auth','00000000-0000-4000-8000-000000000001'); SET ROLE config_runtime",
  );
  await db.exec(
    "RESET ROLE; INSERT INTO manager_accounts(github_id,role) VALUES ('203','owner'); SET ROLE config_runtime",
  );
  assert.equal(
    await editor.save(change(0, "101", "employee")),
    "last",
    "unlinked owners cannot take over",
  );
  const add = form("add", 0, {
    target: "00000000-0000-4000-8000-000000000002",
    targetRole: "owner",
    status: "active",
  });
  for (const key of ["role", "actor", "installation", "enabledModules"]) {
    add.set(key, "owner");
    assert.equal(await editor.save(add), "invalid");
    add.delete(key);
  }
  assert.equal(
    await (await ownerContext({ ...context, origin: "https://b.test" })).save(add),
    "invalid",
  );
  assert.equal(await editor.save(add), "saved");
  assert.equal(await editor.save(add), "conflict");
  assert.equal(await editor.save(change(1, "1000000000000000000", "employee")), "saved");
  assert.equal(await editor.save(change(2, "101", "employee")), "last");
  const selected = form("modules", 1, { overview: "on", production: "on" });
  assert.equal(await editor.save(selected), "saved");
  assert.equal(await editor.save(selected), "conflict");
  assert.deepEqual((await editor.read()).settings.enabledModules, ["overview", "production"]);
  await assert.rejects(db.exec("DELETE FROM culina_config.access_audit"), /permission denied/);
  await db.exec("RESET ROLE");
  assert.deepEqual(
    await rows(
      db,
      "SELECT actor,target,prior_role,new_role FROM culina_config.access_audit ORDER BY revision",
    ),
    [
      { actor: "101", target: "1000000000000000000", prior_role: null, new_role: "owner" },
      { actor: "101", target: "1000000000000000000", prior_role: "owner", new_role: "employee" },
    ],
  );
  await db.exec("ALTER TABLE culina_config.access_audit ADD CHECK(revision<3)");
  await assert.rejects(editor.save(change(2, "1000000000000000000", "owner")));
  assert.equal(
    (await editor.read()).members.find((m) => m.id === "1000000000000000000").role,
    "employee",
  );
});

test("configuration 001 upgrades once without importing again and failed upgrades roll back", async (t) => {
  preferences(t);
  const db = await database(t);
  await legacyConfiguration(db, runtime, owner.subject, 1);
  const before = (await audit(db)).map((row) => ({ ...row, onboarding_step: null }));
  await assert.rejects(readConfiguration(db));
  await assert.rejects(
    db.transaction(async (tx) => {
      await migrateConfiguration(tx, upgrade);
      throw Error("interrupt");
    }),
    /interrupt/,
  );
  assert.equal(
    (await rows(db, "SELECT to_regclass('culina_config.access_audit') AS table_name"))[0]
      .table_name,
    null,
  );
  await installPlatform(db, runtime, upgrade);
  await installPlatform(db, runtime, upgrade);
  assert.deepEqual(await audit(db), before);
});

test("002 upgrade and public image edits preserve prior bytes on failed replace and isolate installations", async (t) => {
  preferences(t);
  const { default: sharp } = await import("sharp");
  const { ownerContext } = await import("../lib/owner.ts");
  const { publicImage } = await import("../lib/brand-images.ts");
  const a = await database(t),
    b = await database(t);
  await legacyConfiguration(a, runtime, owner.subject, 2);
  await installPlatform(b, runtime, init);
  const original = (await audit(a)).map((row) => ({ ...row, onboarding_step: null }));
  await assert.rejects(readConfiguration(a));
  await assert.rejects(
    a.transaction(async (tx) => {
      await migrateConfiguration(tx, upgrade);
      throw Error("interrupt");
    }),
    /interrupt/,
  );
  assert.equal(
    (await rows(a, "SELECT to_regclass('culina_config.brand_assets') AS name"))[0].name,
    null,
  );
  await installPlatform(a, runtime, upgrade);
  assert.deepEqual(await audit(a), original);
  await a.exec("SET ROLE config_runtime");
  let refreshed = 0;
  const context = {
    db: a,
    origin: "https://a.test",
    key: Buffer.alloc(32),
    verifySession: async () => owner,
    lookup: async () => ({ role: "owner", active: true, actorId: "101" }),
    invalidate: async () => {
      refreshed++;
    },
  };
  const editor = await ownerContext(context);
  const bytes = await sharp({ create: { width: 10, height: 10, channels: 3, background: "red" } })
    .png()
    .toBuffer();
  function form(kind, revision, alt = "Red square above the bakery name") {
    const body = new FormData();
    for (const [name, value] of Object.entries({
      kind,
      revision: String(revision),
      proof: editor.sign(kind, revision),
      confirm: "yes",
    }))
      body.set(name, value);
    if (kind === "logo") {
      body.set("image", new File([bytes], "logo.png", { type: "image/png" }));
      body.set("alt", alt);
    }
    return body;
  }
  for (const alt of ["", " ", "logo", "a.png", "x".repeat(161)])
    assert.equal(await editor.save(form("logo", 1, alt)), "image");
  const forged = form("logo", 1);
  forged.set("path", "/admin/recipes/photo");
  assert.equal(await editor.save(forged), "invalid");
  assert.equal(await editor.save(form("logo", 1)), "saved");
  const current = await readConfiguration(a);
  const id = current.settings.branding.logo.id;
  const image = await publicImage(a, id);
  assert.ok(image?.length);
  assert.equal(await publicImage(b, id), null);
  assert.equal(await editor.save(form("logo", 1)), "conflict");
  await assert.rejects(
    editConfiguration({ ...context }, 2, {
      ...current.settings,
      branding: { ...current.settings.branding, logo: { id: randomUUID(), alt: "Another image" } },
    }),
    /verified upload/,
  );
  await a.exec(
    "RESET ROLE; ALTER TABLE culina_config.configuration_audit ADD CONSTRAINT reject_brand CHECK (revision<3); SET ROLE config_runtime",
  );
  await assert.rejects(editor.save(form("logo", 2)));
  assert.deepEqual(await publicImage(a, id), image);
  assert.equal(refreshed, 1);
  await a.exec(
    "RESET ROLE; ALTER TABLE culina_config.configuration_audit DROP CONSTRAINT reject_brand; SET ROLE config_runtime",
  );
  assert.equal(await editor.save(form("logo", 2)), "saved");
  const replacement = (await readConfiguration(a)).settings.branding.logo.id;
  assert.notEqual(replacement, id);
  assert.equal(await publicImage(a, id), null);
  assert.ok(await publicImage(a, replacement));
  assert.equal(await editor.save(form("remove-logo", 3)), "saved");
  assert.equal(await publicImage(a, replacement), null);
  assert.equal(refreshed, 3);
  await a.exec("RESET ROLE");
  const history = await audit(a);
  assert.equal(history.length, 4);
  assert.equal(history[1].snapshot.branding.logo.id, id);
  assert.equal(history[3].snapshot.branding.logo, undefined);
  assert.equal((await rows(a, "SELECT * FROM culina_config.brand_assets")).length, 0);
});

test("website publication isolates drafts, rejects stale previews and refreshes only after commit", async (t) => {
  preferences(t);
  delete process.env.CULINA_DEV_ACCENT;
  const { ownerContext } = await import("../lib/owner.ts");
  const { draftFields } = await import("../lib/website.ts");
  const a = await database(t),
    b = await database(t);
  for (const db of [a, b]) await installPlatform(db, runtime, init);
  const original = await readConfiguration(a);
  const refresh = [];
  const context = {
    db: a,
    origin: "https://a.test",
    key: Buffer.alloc(32),
    verifySession: async () => owner,
    lookup: async () => ({ role: "owner", active: true, actorId: "101" }),
    invalidate: assert.fail,
    refreshWebsite: async (publicChange) =>
      refresh.push([(await readConfiguration(a)).revision, publicChange]),
  };
  const editor = await ownerContext(context);
  const other = await ownerContext({ ...context, db: b, origin: "https://b.test" });
  const live = async (db) => publicConfig((await readConfiguration(db)).settings);
  function form(kind, revision, extra = {}) {
    const f = new FormData();
    if (kind === "draft") for (const key of draftFields) f.set(key, "");
    for (const [k, v] of Object.entries({
      kind,
      revision: String(revision),
      proof: editor.sign(kind, revision),
      confirm: "yes",
      ...extra,
    }))
      f.set(k, v);
    return f;
  }
  const draft = (revision, patch = {}) =>
    form("draft", revision, {
      headline: "Private headline",
      description: "First description",
      timeZone: "America/Los_Angeles",
      Sunday: "22:00-02:00",
      locations: "Market Hall\r\nOld Wharf",
      instagram: "https://instagram.com/example",
      email: "mill@example.test",
      ...patch,
    });
  assert.equal(await other.save(draft(1)), "invalid");
  assert.equal(await editor.save(draft(1)), "saved");
  assert.equal(await editor.save(draft(1)), "conflict");
  assert.equal((await live(a)).description, original.settings.website.description);
  assert.doesNotMatch(JSON.stringify(await live(a)), /Private headline|Market Hall|mill@example/);
  const before = (await editor.read()).settings.website.draft;
  assert.deepEqual(before.hours, [
    { day: 1, opens: "00:00", closes: "02:00" },
    { day: 7, opens: "22:00", closes: "24:00" },
  ]);
  for (const patch of [
    { timeZone: "Area/Nowhere" },
    { Monday: "01:00-09:00" },
    { Sunday: "22:00-22:00" },
    { Monday: "09:00-25:00" },
    { email: "not-an-email" },
    { locations: "Same\nSame" },
    { instagram: "javascript:alert(1)" },
    { instagram: "https://instagram.com.evil.test/me" },
    { facebook: "https://facebook.com@evil.test/me" },
    { facebook: "https://facebook.com/redirect?url=evil" },
    { instagram: "https://www.instagram.com/%2f%2fevil" },
  ]) {
    assert.equal(await editor.save(draft(2, patch)), "content", JSON.stringify(patch));
  }
  assert.deepEqual((await editor.read()).settings.website.draft, before);
  assert.equal(await editor.save(form("publish", 2, { headline: "forged" })), "invalid");
  assert.equal(await editor.save(form("publish", 2, { confirm: "no" })), "invalid");
  assert.equal(await editor.save(form("publish", 2)), "saved");
  assert.deepEqual((await live(a)).homepage, before);
  assert.equal((await live(b)).homepage, undefined);
  assert.equal(
    await editor.save(draft(3, { description: "Next draft", timeZone: "Asia/Manila" })),
    "saved",
  );
  assert.equal(await editor.save(form("publish", 2)), "conflict");
  assert.equal((await live(a)).description, "First description");
  assert.equal((await live(a)).homepage.timeZone, "America/Los_Angeles");
  assert.equal(await editor.save(form("withdraw", 4)), "saved");
  assert.equal((await live(a)).description, "");
  assert.equal((await live(a)).homepage, undefined);
  assert.equal((await editor.read()).settings.website.draft.description, "Next draft");
  assert.deepEqual(refresh, [
    [2, false],
    [3, true],
    [4, false],
    [5, true],
  ]);
  await a.exec(
    "ALTER TABLE culina_config.configuration_audit ADD CONSTRAINT reject_site CHECK(revision<6)",
  );
  await assert.rejects(editor.save(form("publish", 5)));
  assert.equal(refresh.length, 4);
  assert.equal((await live(a)).homepage, undefined);
  await a.exec("ALTER TABLE culina_config.configuration_audit DROP CONSTRAINT reject_site");
  const retry = await ownerContext({
    ...context,
    refreshWebsite: async () => {
      throw Error("refresh interrupted");
    },
  });
  assert.equal(await retry.save(form("publish", 5)), "refresh");
  assert.equal(await editor.save(form("publish", 5)), "conflict");
  assert.equal((await live(a)).homepage.timeZone, "Asia/Manila");
  assert.equal((await live(a)).timeZone, original.settings.timeZone);
  assert.deepEqual((await readConfiguration(a)).settings.locations, original.settings.locations);
  assert.deepEqual(await readConfiguration(b), original);
});

test("owners publish a revision of page choices without changing homepage or listing approvals", async (t) => {
  preferences(t);
  delete process.env.CULINA_DEV_ACCENT;
  const { ownerContext } = await import("../lib/owner.ts");
  const db = await database(t);
  await installPlatform(db, runtime, init);
  const refresh = [];
  const context = {
    db,
    origin: "https://a.test",
    key: Buffer.alloc(32),
    verifySession: async () => owner,
    lookup: async () => ({ role: "owner", active: true, actorId: "101" }),
    invalidate: assert.fail,
    refreshWebsite: async (published, section) =>
      refresh.push([(await readConfiguration(db)).revision, published, section]),
  };
  const editor = await ownerContext(context);
  const form = (kind, revision, inputs = {}) => {
    const data = new FormData();
    for (const [key, value] of Object.entries({
      kind,
      revision,
      proof: editor.sign(kind, revision),
      confirm: "yes",
      ...inputs,
    }))
      data.set(key, String(value));
    return data;
  };
  const draft = form("pages-draft", 1, {
    destinations: "schedule,menu",
    menuOrder: "name",
    marketDates: "next",
  });
  const original = await readConfiguration(db);
  const installation = (settings) => createStorage(db, publicConfig(settings));
  const { store } = installation(original.settings);
  const market = await store.save(owner.subject, "market", {
    name: "Spring fair",
    address: "Town Square",
    date: "2099-04-01",
    start: "09:00",
    end: "11:00",
  });
  await store.change(owner.subject, market, 1, { reviewed: true });
  const before = await operationalState(db);
  const other = await ownerContext({ ...context, origin: "https://b.test" });
  assert.equal(await other.save(draft), "invalid");
  assert.equal(await editor.save(form("pages-publish", 1)), "invalid");
  assert.equal(await editor.save(draft), "saved");
  const saved = (await editor.read()).settings;
  assert.deepEqual(publicConfig(saved), publicConfig(original.settings));
  assert.equal(await editor.save(draft), "conflict");
  const invalid = form("pages-publish", 2, { menuOrder: "recent" });
  assert.equal(await editor.save(invalid), "invalid");
  assert.equal(await editor.save(form("pages-publish", 2, { confirm: "no" })), "invalid");
  draft.append("destinations", "home");
  assert.equal(await editor.save(draft), "invalid");
  assert.equal(await editor.save(form("pages-publish", 2)), "saved");
  const published = (await editor.read()).settings;
  assert.deepEqual(published.navigation, ["home", "schedule", "menu"]);
  assert.deepEqual(publicConfig(published).listings, { menuOrder: "name", marketDates: "next" });
  assert.equal(
    (await installation(published).publicView("schedule")).markets[0].name,
    "Spring fair",
  );
  assert.equal(await editor.save(form("pages-withdraw", 3)), "saved");
  const withdrawn = (await editor.read()).settings;
  assert.deepEqual(withdrawn.navigation, ["home"]);
  assert.deepEqual((await installation(withdrawn).publicView("schedule")).markets, []);
  assert.deepEqual(withdrawn.website.pagesDraft, saved.website.pagesDraft);
  assert.equal(withdrawn.website.description, original.settings.website.description);
  await installPlatform(db, runtime, upgrade);
  assert.deepEqual((await readConfiguration(db)).settings, withdrawn);
  assert.deepEqual(await operationalState(db), before);
  assert.deepEqual(refresh, [
    [2, false, "pages"],
    [3, true, "pages"],
    [4, true, "pages"],
  ]);
  assert.equal((await audit(db)).length, 4);
});

test("signed preset switches and operator upgrades preserve branding, drafts and approved markets", async (t) => {
  preferences(t);
  delete process.env.CULINA_DEV_ACCENT;
  const { default: sharp } = await import("sharp");
  const { prepareImage, publicImage } = await import("../lib/brand-images.ts");
  const { ownerContext } = await import("../lib/owner.ts");
  const db = await database(t);
  await installPlatform(db, runtime, init);
  const { settings } = await readConfiguration(db);
  const png = await sharp({ create: { width: 20, height: 10, channels: 3, background: "green" } })
    .png()
    .toBuffer();
  const image = await prepareImage(
    "logo",
    new File([png], "mill.png", { type: "image/png" }),
    "Green mill",
  );
  const { id, alt, bytes } = image.upload;
  const published = {
    headline: "Mill mornings",
    description: "Fresh bread",
    contact: { email: "shop@example.test" },
    locations: ["Main Hall"],
    hours: [{ day: 3, opens: "07:00", closes: "10:00" }],
    social: {},
    timeZone: "UTC",
  };
  await editConfiguration(
    editor(db, owner, () => {}),
    1,
    {
      ...settings,
      businessType: "bakery",
      navigation: ["home", "schedule", "menu"],
      branding: { logo: { id, alt }, paper: "white", heading: "serif" },
      website: {
        ...settings.website,
        published,
        draft: { ...published, headline: "Private changes" },
        listings: { menuOrder: "name", marketDates: "next" },
        pagesDraft: { navigation: ["home"], menuOrder: "category", marketDates: "all" },
      },
    },
    image,
  );
  const before = (await readConfiguration(db)).settings;
  const { store } = createStorage(db, publicConfig(before));
  const event = await store.save(owner.subject, "market", {
    name: "Spring fair",
    address: "Town Square",
    date: "2099-04-01",
    start: "09:00",
    end: "11:00",
  });
  await store.change(owner.subject, event, 1, { reviewed: true });
  const records = await operationalState(db);
  const refresh = [];
  const context = {
    db,
    origin: "https://a.test",
    key: Buffer.alloc(32),
    verifySession: async () => owner,
    lookup: async () => ({ role: "owner", active: true, actorId: "101" }),
    invalidate: async () => refresh.push((await readConfiguration(db)).revision),
  };
  const controls = await ownerContext(context);
  function form(revision, preset, extra = {}) {
    const data = new FormData();
    for (const [name, value] of Object.entries({
      kind: "preset",
      revision,
      preset,
      confirm: "yes",
      proof: controls.sign("preset", revision, preset),
      ...extra,
    }))
      data.set(name, String(value));
    return data;
  }
  for (const invalid of [
    form(2, "constructor"),
    form(2, "cafe", { preset: "restaurant" }),
    form(2, "bakery", { confirm: "no" }),
    form(2, "cafe", { accent: "#123456" }),
  ])
    assert.equal(await controls.save(invalid), "invalid");
  const second = await ownerContext({ ...context, origin: "https://b.test" });
  assert.equal(await second.save(form(2, "cafe")), "invalid");

  for (const [revision, preset] of [
    [2, "food-truck"],
    [3, "restaurant"],
    [4, "classic"],
  ]) {
    const selection = form(revision, preset);
    assert.equal(await controls.save(selection), "saved");
    assert.equal(await controls.save(selection), "conflict");
    const current = await readConfiguration(db);
    assert.deepEqual(
      current.settings,
      preset === "classic"
        ? before
        : {
            ...before,
            website: { ...before.website, preset },
          },
    );
    const history = await audit(db);
    await installPlatform(db, runtime, upgrade);
    assert.deepEqual(await readConfiguration(db), current);
    assert.deepEqual(await audit(db), history);
    assert.deepEqual(await operationalState(db), records);
    assert.deepEqual(await publicImage(db, id), Uint8Array.from(bytes));
    const config = publicConfig(current.settings);
    assert.deepEqual(config.homepage, published);
    assert.doesNotMatch(JSON.stringify(config), /Private changes/);
    assert.equal(config.storefrontTheme.preset ?? "classic", preset);
    assert.deepEqual(config.storefrontTheme.tokens, {
      accent: "#225566",
      paper: "white",
      heading: "serif",
    });
    assert.equal(
      (await createStorage(db, config).publicView("schedule")).markets[0].name,
      "Spring fair",
    );
  }
  assert.deepEqual(refresh, [3, 4, 5]);
  assert.deepEqual(
    (await audit(db)).map((row) => row.snapshot.website.preset),
    [undefined, undefined, "food-truck", "restaurant", undefined],
  );
});
