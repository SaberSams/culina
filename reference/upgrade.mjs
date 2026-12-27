import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { createKitchen } from "@sabersams/culina-kitchen";
import { adapter } from "./installation.mjs";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { initialize, initializeModules, provision } from "@sabersams/culina-db/migrations";
import { checkInstallation } from "@sabersams/culina-db/installation";

// Freeze the exact core SQL from the reviewed v0.1.0 baseline rather than generating a
// new database using the target installer. The three hashes were compared to main.
const hashes = {
  baseline: "299ce0c4fe0b60ad82464b836182d6dd04aae906c9bf9c8dc9b3ea78edc37a1d",
  "001": "843acada0ad7e4dfd3288938397919eadc557d8a8f73101cbaa80a3c4f229827",
  "002": "fa441d7682c2cf5b5218b353fd0b1c1bad44c4da2cfc9d87f142aaab468c4d61",
};
const hash = (s) => createHash("sha256").update(s).digest("hex");
export async function upgrade(sqlDir) {
  const sources = Object.fromEntries(
    Object.entries(hashes).map(([name, expected]) => {
      const sql = readFileSync(join(sqlDir, name + ".sql"), "utf8").replace(/\r\n/g, "\n");
      assert.equal(hash(sql), expected, name + " historical SQL");
      return [name, sql];
    }),
  );
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE culina_schema_migrations (
 version text PRIMARY KEY, checksum text NOT NULL, origin text NOT NULL,
 applied_at timestamptz NOT NULL DEFAULT now())`);
    await db.exec(sources.baseline);
    for (const version of ["001", "002"]) {
      await db.exec(sources[version]);
      const checksum =
        version === "001"
          ? hash(sources.baseline + "\0" + sources[version])
          : hash(sources[version]);
      await db.query(
        "INSERT INTO culina_schema_migrations(version,checksum,origin) VALUES($1,$2,'fresh')",
        [version, checksum],
      );
    }
    await db.exec(`
 INSERT INTO manager_accounts(github_id,role) VALUES ('123','owner');
 INSERT INTO locations(id,name) VALUES ('prep','Prep');
 INSERT INTO culina_stock_location(location_id) VALUES ('prep');
 INSERT INTO ingredient_catalog(id,name,unit,unit_dimension,preferred_unit) VALUES ('grain','Grain','g','mass','g');
 INSERT INTO inventory_balances(ingredient_id,location_id,quantity) VALUES ('grain','prep',123.456);
 CREATE SCHEMA legacy;
 CREATE TABLE legacy.records(id int PRIMARY KEY,note text);
 INSERT INTO legacy.records VALUES (1,'preserve');
 `);
    const oldCount = randomUUID();
    await db.query(
      "INSERT INTO inventory_count_sessions(id,location_id,actor_id) VALUES ($1,'prep','123')",
      [oldCount],
    );
    await db.query(
      "INSERT INTO inventory_count_manual(session_id,ingredient_id,entered_quantity,entered_unit,quantity_base) VALUES ($1,'grain',7,'g',7)",
      [oldCount],
    );
    const snapshot = async () => ({
      core: (
        await db.query(
          "SELECT * FROM culina_schema_migrations WHERE version IN ('001','002') ORDER BY version",
        )
      ).rows,
      accounts: (await db.query("SELECT * FROM manager_accounts")).rows,
      stock: (
        await db.query(
          "SELECT ingredient_id,location_id,quantity,updated_at FROM inventory_balances",
        )
      ).rows,
      manual: (await db.query("SELECT * FROM inventory_count_manual")).rows,
      legacy: (await db.query("SELECT * FROM legacy.records")).rows,
    });
    const before = await snapshot();
    const config = {
      locationId: "prep",
      schema: "operations",
      modules: [
        "overview",
        "inventory",
        "purchasing",
        "recipes",
        "catalog",
        "costing",
        "production",
      ],
    };
    await assert.rejects(
      checkInstallation(db, { locationId: "prep", modules: ["overview"] }),
      /history/,
    );
    assert.equal(await initialize(db), "upgraded");
    assert.equal(await initialize(db), "unchanged");
    assert.deepEqual(
      (
        await db.query(
          "SELECT version,origin,checksum FROM culina_schema_migrations WHERE version='003'",
        )
      ).rows,
      [
        {
          version: "003",
          origin: "fresh",
          checksum: hash(readFileSync(join(sqlDir, "003.sql"), "utf8").replace(/\r\n/g, "\n")),
        },
      ],
    );
    assert.equal(
      await provision(db, { locationId: "prep", locationName: "Prep", ownerGithubId: "123" }),
      "unchanged",
    );
    const kitchen = createKitchen({ locationId: "prep", categories: ["Bread"], db: adapter(db) });
    await assert.rejects(kitchen.closeCount(oldCount, "123", "complete"), /Inventory changed/);
    assert.equal((await kitchen.readCountSession(oldCount)).session.status, "open");
    assert.equal(await kitchen.closeCount(oldCount, "123", "cancel"), 0);
    await assert.rejects(checkInstallation(db, config));
    assert.deepEqual(await initializeModules(db, config), [
      "catalog-001",
      "costing-001",
      "production-001",
    ]);
    await checkInstallation(db, config);
    assert.deepEqual(await initializeModules(db, config), []);
    assert.deepEqual(await snapshot(), before);
    console.log(
      "Verified v0.1.0 core schema and ledger upgrade, optional modules, preserved stock and legacy data",
    );
  } finally {
    await db.close();
  }
}
