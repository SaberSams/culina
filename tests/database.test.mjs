import { test } from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { dedicatedClient, inventoryAt, withDatabase } from "@sabersams/culina-db";
import {
  initialize,
  provision,
  migrateApplication,
  migrationManifest,
} from "@sabersams/culina-db/migrations";
const config = { ownerGithubId: "12345", locationId: "bakery", locationName: "Bake kitchen" };
async function open(t) {
  const db = new PGlite();
  t.after(() => db.close());
  return db;
}
test("fresh schema is seed-free, repeatable and isolated", async (t) => {
  const a = await open(t),
    b = await open(t);
  assert.equal(await initialize(a), "installed");
  assert.equal(await initialize(b), "installed");
  for (const table of [
    "manager_accounts",
    "locations",
    "ingredient_catalog",
    "recipe_cards",
    "inventory_balances",
    "culina_stock_location",
  ]) {
    assert.deepEqual((await a.query("select * from " + table)).rows, []);
  }
  assert.equal(await provision(a, config), "created");
  await provision(b, { ownerGithubId: "6789", locationId: "prep", locationName: "Prep kitchen" });
  await a.exec(`UPDATE locations SET name='Renamed';
 INSERT INTO ingredient_catalog(id,name,unit,unit_dimension,preferred_unit) VALUES('flour','Flour','g','mass','kg');
 INSERT INTO inventory_balances(ingredient_id,location_id,quantity) VALUES ('flour','bakery',123.45678);
 INSERT INTO locations(id,name) VALUES ('other','Other');`);
  assert.equal(await initialize(a), "unchanged");
  assert.equal((await inventoryAt(a, "bakery"))[0].quantity, "123.45678");
  assert.deepEqual(await inventoryAt(b, "prep"), []);
  assert.equal((await inventoryAt(a, "other"))[0].quantity, null);
  assert.equal(await provision(a, config), "unchanged");
  assert.equal(
    (await a.query("SELECT name FROM locations WHERE id='bakery'")).rows[0].name,
    "Renamed",
  );
  assert.equal(
    (await a.query("SELECT quantity::text FROM inventory_balances")).rows[0].quantity,
    "123.45678",
  );
  await assert.rejects(
    a.exec("INSERT INTO inventory_balances(ingredient_id,location_id) VALUES ('flour','other')"),
    /primary stock/,
  );
  await assert.rejects(a.exec("UPDATE locations SET active=false WHERE id='bakery'"));
  assert.deepEqual((await b.query("SELECT github_id FROM manager_accounts")).rows, [
    { github_id: "6789" },
  ]);
  assert.deepEqual((await b.query("SELECT * FROM ingredient_catalog")).rows, []);
  await assert.rejects(provision(a, { ...config, ownerGithubId: "222" }), /Conflicting/);
  await a.exec("UPDATE manager_accounts SET active=false");
  await assert.rejects(provision(a, config), /Conflicting/);
});
test("detects structural drift and invalid history without recording changes", async (t) => {
  const db = await open(t);
  await db.exec("CREATE TABLE foreign_data(id int)");
  await assert.rejects(initialize(db), /empty schema/);
  assert.equal(
    (await db.query("select to_regclass('culina_schema_migrations') as ledger")).rows[0].ledger,
    null,
  );
  await db.exec("DROP TABLE foreign_data");
  await initialize(db);
  await db.exec("DROP INDEX ingredient_unique_name");
  await assert.rejects(initialize(db), /schema drift/);
  await db.exec("UPDATE culina_schema_migrations SET checksum='changed'");
  await assert.rejects(initialize(db), /history/);
  await assert.rejects(provision(db, config), /fresh/);
});
test("leased connection rolls back failed work and rejects overlapping calls", async (t) => {
  const db = await open(t);
  const adapter = dedicatedClient(db);
  await adapter.transaction(async (tx) => {
    await tx.exec("CREATE TABLE sample(id int)");
    await assert.rejects(
      adapter.transaction(async () => {}),
      /already in use/,
    );
  });
  await assert.rejects(
    adapter.transaction(async (tx) => {
      await tx.exec("INSERT INTO sample VALUES(1)");
      throw Error("abort");
    }),
    /abort/,
  );
  assert.deepEqual((await db.query("select * from sample")).rows, []);
});

test("application upgrades preserve snapshots and roll back SQL, ledger and seed together", async (t) => {
  const a = await open(t);
  await initialize(a);
  const first = {
    name: "001_prices.sql",
    sql: "CREATE TABLE shop.prices(id int primary key, revision int, cost numeric);\nINSERT INTO shop.prices VALUES(4,7,12.35)",
  };
  const second = { name: "002_index.sql", sql: "CREATE INDEX price_index ON shop.prices(cost)" };
  const opts = { schema: "shop", lockKey: [123, 456], sources: [first] };
  assert.deepEqual(await migrateApplication(a, { ...opts, dryRun: true }), [first.name]);
  assert.equal((await a.query("select to_regnamespace('shop') as id")).rows[0].id, null);
  await migrateApplication(a, opts);
  const upgraded = {
    ...opts,
    sources: [{ ...first, sql: first.sql.replace("\n", "\r\n") }, second],
  };
  await assert.rejects(
    migrateApplication(a, {
      ...upgraded,
      seed: async (tx) => {
        await tx.exec("DELETE FROM shop.prices");
        throw Error("cancel seed");
      },
    }),
    /cancel seed/,
  );
  assert.equal((await a.query("select to_regclass('shop.price_index') as id")).rows[0].id, null);
  assert.deepEqual(await migrateApplication(a, upgraded), [second.name]);
  assert.deepEqual(await migrateApplication(a, upgraded), []);
  await assert.rejects(migrateApplication(a, opts), /ledger mismatch/);
  await assert.rejects(
    migrateApplication(a, { ...upgraded, sources: [{ ...first, sql: "SELECT 1" }, second] }),
    /ledger mismatch/,
  );
  assert.throws(() => migrationManifest([second]), /Invalid migration/);
  assert.throws(() => migrationManifest([first, first]), /Invalid migration/);
  await assert.rejects(migrateApplication(a, { ...opts, schema: 'bad"' }), /Invalid application/);
  assert.deepEqual((await a.query("SELECT id,revision,cost::text FROM shop.prices")).rows, [
    { id: 4, revision: 7, cost: "12.35" },
  ]);
  assert.equal(await initialize(a), "unchanged");
});

test("a one-use pool closes on connect failure, rollback and success", async () => {
  const events = [];
  const pool = {
    async connect() {
      return {
        async query(sql) {
          events.push(sql);
          return { rows: [] };
        },
        release(discard) {
          events.push(discard);
        },
      };
    },
    async end() {
      events.push("end");
    },
  };
  await assert.rejects(
    withDatabase(
      {
        ...pool,
        async connect() {
          throw Error("offline");
        },
      },
      async () => {},
    ),
    /offline/,
  );
  await assert.rejects(
    withDatabase(pool, (db) =>
      db.transaction(async () => {
        throw Error("failed");
      }),
    ),
    /failed/,
  );
  const expired = await withDatabase(pool, async (db) => {
    await db.transaction((tx) => tx.exec("SELECT 1"));
    return db;
  });
  await assert.rejects(
    expired.transaction(async () => {}),
    /expired/,
  );
  assert.deepEqual(events, [
    "end",
    "BEGIN",
    "ROLLBACK",
    true,
    "end",
    "BEGIN",
    "SELECT 1",
    "COMMIT",
    true,
    "end",
  ]);
});

test("002 upgrades 001 atomically, preserves history and rejects invalid raw quantities", async (t) => {
  const db = await open(t);
  const source = (name) =>
    readFileSync(new URL("../packages/db/sql/" + name + ".sql", import.meta.url), "utf8").replace(
      /\r\n/g,
      "\n",
    );
  const baseline = source("baseline"),
    migration = source("001");
  const checksum = createHash("sha256")
    .update(baseline + "\0" + migration)
    .digest("hex");
  await db.exec(baseline);
  await db.exec(migration);
  await db.exec(
    "CREATE TABLE culina_schema_migrations (version text PRIMARY KEY, checksum text NOT NULL, origin text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
  );
  await db.query(
    "INSERT INTO culina_schema_migrations(version,checksum,origin) VALUES ('001',$1,'fresh')",
    [checksum],
  );
  await db.exec(`INSERT INTO manager_accounts(github_id,role) VALUES ('12345','owner');
    INSERT INTO locations(id,name) VALUES ('bakery','Bakery');
    INSERT INTO culina_stock_location(location_id) VALUES ('bakery');
    INSERT INTO ingredient_catalog(id,name,unit,unit_dimension,preferred_unit) VALUES ('flour','Flour','g','mass','g');
    INSERT INTO inventory_balances(ingredient_id,location_id,quantity) VALUES ('flour','bakery','NaN');`);
  await assert.rejects(initialize(db), /balance_quantity_finite/);
  assert.deepEqual(
    (await db.query("SELECT version, checksum FROM culina_schema_migrations")).rows,
    [{ version: "001", checksum }],
  );
  await db.exec("UPDATE inventory_balances SET quantity=1.125");
  assert.equal(await initialize(db), "upgraded");
  assert.equal(await initialize(db), "unchanged");
  assert.equal(
    (await db.query("SELECT quantity::text FROM inventory_balances")).rows[0].quantity,
    "1.125",
  );
  assert.equal(
    (await db.query("SELECT checksum FROM culina_schema_migrations WHERE version='001'")).rows[0]
      .checksum,
    checksum,
  );
  const session = randomUUID();
  await db.query(
    "INSERT INTO inventory_count_sessions(id,location_id,actor_id) VALUES ($1,'bakery','12345')",
    [session],
  );
  for (const invalid of ["NaN", "Infinity", "-Infinity", "-1"]) {
    for (const [statement, args] of [
      ["UPDATE inventory_balances SET quantity=$1::numeric", [invalid]],
      [
        "INSERT INTO inventory_count_manual(session_id,ingredient_id,entered_quantity,entered_unit,quantity_base) VALUES ($2,'flour',$1::numeric,'g',0)",
        [invalid, session],
      ],
      [
        "INSERT INTO inventory_count_manual(session_id,ingredient_id,entered_quantity,entered_unit,quantity_base) VALUES ($2,'flour',0,'g',$1::numeric)",
        [invalid, session],
      ],
      [
        "INSERT INTO barcode_packages(barcode,ingredient_id,package_quantity,package_unit,name) VALUES ('abcd','flour',$1::numeric,'g','Flour')",
        [invalid],
      ],
      [
        "INSERT INTO inventory_count_scans(id,session_id,barcode,ingredient_id,package_quantity,package_unit,quantity_base) VALUES ($3,$2,'abcd','flour',1,'g',$1::numeric)",
        [invalid, session, randomUUID()],
      ],
      [
        "INSERT INTO inventory_count_applied(session_id,ingredient_id,quantity_before,quantity_after) VALUES ($2,'flour',$1::numeric,0)",
        [invalid, session],
      ],
      [
        "INSERT INTO inventory_transactions(ingredient_id,location_id,actor_id,kind,quantity_delta,quantity_after,reason) VALUES ('flour','bakery','12345','count',0,$1::numeric,'test')",
        [invalid],
      ],
    ])
      await assert.rejects(db.query(statement, args));
  }
  for (const invalid of ["-0.0000001", "0.0000001", "10000000000"])
    await assert.rejects(
      db.query(
        "INSERT INTO inventory_count_manual(session_id,ingredient_id,entered_quantity,entered_unit,quantity_base) VALUES ($2,'flour',$1::numeric,'g',0)",
        [invalid, session],
      ),
    );
  for (const invalid of ["NaN", "Infinity", "-Infinity"])
    await assert.rejects(
      db.query(
        "INSERT INTO inventory_transactions(ingredient_id,location_id,actor_id,kind,quantity_delta,quantity_after,reason) VALUES ('flour','bakery','12345','use',$1::numeric,0,'test')",
        [invalid],
      ),
    );
  await db.exec(
    "INSERT INTO inventory_transactions(ingredient_id,location_id,actor_id,kind,quantity_delta,quantity_after,reason) VALUES ('flour','bakery','12345','use',-1.125,0,'test')",
  );
  await db.exec("UPDATE inventory_balances SET quantity=NULL");
  assert.equal((await db.query("SELECT quantity FROM inventory_balances")).rows[0].quantity, null);
});
