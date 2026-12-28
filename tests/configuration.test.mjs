import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { initialize, initializeModules, provision } from "@sabersams/culina-db/migrations";
import { checkInstallation } from "@sabersams/culina-db/installation";
import { installPlatform, migrateConfiguration } from "../starter/scripts/configuration.ts";
import {
  ConfigurationConflict,
  editConfiguration,
  readConfiguration,
  storagePlan,
} from "../starter/lib/configuration.ts";

const runtime = "config_runtime";
const init = { kind: "init", ownerGithubId: "101" };
const upgrade = { kind: "upgrade", importSettings: false };
const legacy = { kind: "upgrade", importSettings: true };
const owner = { provider: "github", subject: "101" };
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
    installPlatform(db, runtime, { ...init, ownerGithubId: "202" }),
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
  await provision(db, { ownerGithubId: "101", locationId: "mill", locationName: "Original" });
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
  await db.exec(readFileSync("packages/db/sql/baseline.sql", "utf8"));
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
  await installPlatform(b, runtime, { ...init, ownerGithubId: "202" });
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
    { provider: "google", subject: "101" },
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
