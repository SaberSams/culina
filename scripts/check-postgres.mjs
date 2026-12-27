import { listingStore } from "@sabersams/culina-catalog/listings";
// Only the isolated, randomly mapped PostgreSQL service in this workflow.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createKitchen } from "@sabersams/culina-kitchen";
import { Client } from "pg";
import { dedicatedClient } from "@sabersams/culina-db";
import {
  initialize,
  provision,
  initializeModules,
  migrateApplication,
} from "@sabersams/culina-db/migrations";
const port = Number(process.env.CULINA_CI_PORT);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const clients = [0, 1].map(
  () =>
    new Client({
      host: "127.0.0.1",
      port,
      user: "postgres",
      database: "culina_ci",
      password: "disposable-ci",
      statement_timeout: 15000,
    }),
);
try {
  await Promise.all(clients.map((client) => client.connect()));
  const connections = clients.map((c) =>
    dedicatedClient({ exec: (s) => c.query(s), query: (s, args) => c.query(s, args) }),
  );
  const outcomes = await Promise.all(connections.map((db) => initialize(db)));
  assert.deepEqual(outcomes.sort(), ["installed", "unchanged"]);
  const migrations = await Promise.all(
    connections.map((db) =>
      migrateApplication(db, {
        schema: "fixture",
        lockKey: [223, 34],
        sources: [
          { name: "001_items.sql", sql: "CREATE TABLE fixture.items(id integer PRIMARY KEY)" },
        ],
      }),
    ),
  );
  assert.deepEqual(migrations.map((files) => files.length).sort(), [0, 1]);
  const attempts = await Promise.allSettled(
    connections.map((db, i) =>
      provision(db, {
        ownerGithubId: String(100 + i),
        locationId: "kitchen",
        locationName: "Kitchen",
      }),
    ),
  );
  assert.equal(attempts.filter((a) => a.status === "fulfilled").length, 1);
  assert.match(
    attempts.find((a) => a.status === "rejected").reason.message,
    /Conflicting bootstrap/,
  );
  const { rows } = await clients[0].query(
    "SELECT (SELECT count(*)::int FROM manager_accounts) AS owners,(SELECT count(*)::int FROM culina_schema_migrations) AS migrations,(SELECT count(*)::int FROM culina_stock_location) AS locations",
  );
  assert.deepEqual(rows, [{ owners: 1, migrations: 3, locations: 1 }]);
  const installed = await Promise.all(
    connections.map((db) =>
      initializeModules(db, {
        locationId: "kitchen",
        schema: "operations",
        modules: ["overview", "production"],
      }),
    ),
  );
  assert.deepEqual(installed.map((result) => result.length).sort(), [0, 3]);
  const actor = String(100 + attempts.findIndex((a) => a.status === "fulfilled"));
  await clients[0].query(`
    INSERT INTO ingredient_catalog(id,name,unit,unit_dimension,preferred_unit)
    VALUES ('flour','Flour','g','mass','g');
    INSERT INTO inventory_balances(ingredient_id,location_id,quantity)
    VALUES ('flour','kitchen',0)`);
  const kitchenFor = (client, beforeQuery) =>
    createKitchen({
      locationId: "kitchen",
      categories: ["cookies"],
      db: {
        pool: () => ({
          connect: async () => ({
            async query(sql, args) {
              await beforeQuery?.(sql);
              return client.query(sql, args);
            },
            release() {},
          }),
          async end() {},
        }),
      },
    });
  const kitchens = clients.map((client) => kitchenFor(client));
  async function waitForBlock() {
    const until = Date.now() + 5000;
    while (Date.now() < until) {
      const result = await clients[0].query(
        "SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS blocked",
        [clients[0].processID, clients[1].processID],
      );
      if (result.rows[0].blocked) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail("Second transaction did not wait for the first");
  }
  const movement = {
    ingredient: "flour",
    actor,
    kind: "receive",
    quantity: "5",
    unit: "g",
    reason: "delivery",
    operation: randomUUID(),
  };
  await Promise.all(kitchens.map((k) => k.recordMovement(movement)));
  const operation = randomUUID();
  const race = await Promise.allSettled(
    kitchens.map((k, i) => k.recordMovement({ ...movement, operation, reason: String(i) })),
  );
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(race.find((r) => r.status === "rejected").reason.message, /already used/);
  const stock = await clients[0].query(`
    SELECT quantity::int, (SELECT count(*)::int FROM inventory_transactions) AS movements
    FROM inventory_balances WHERE ingredient_id='flour' AND location_id='kitchen'`);
  assert.deepEqual(stock.rows, [{ quantity: 10, movements: 2 }]);
  // Distinct operations on the same stock row cannot lose updates or create negative stock.
  const use = { ...movement, kind: "use", quantity: "7" };
  const uses = await Promise.allSettled(
    kitchens.map((k) => k.recordMovement({ ...use, operation: randomUUID() })),
  );
  assert.equal(uses.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(uses.find((r) => r.status === "rejected").reason.message, /Movement rejected/);
  assert.equal(
    (
      await clients[0].query(
        "SELECT quantity::int FROM inventory_balances WHERE ingredient_id='flour'",
      )
    ).rows[0].quantity,
    3,
  );

  await kitchens[0].registerBarcode(
    {
      barcode: "FLOUR-1",
      ingredient_id: "flour",
      name: "Flour",
      package_quantity: "1",
      package_unit: "g",
    },
    actor,
  );
  const sessions = [randomUUID(), randomUUID()];
  for (const id of sessions)
    await clients[0].query(
      "INSERT INTO inventory_count_sessions(id,location_id,actor_id,shift_close) VALUES ($1,'kitchen',$2,false)",
      [id, actor],
    );
  // Force both independent sessions past the replay lookup before the insert
  // so the unique-index conflict, not just a sequential lookup, is exercised.
  let ready = 0;
  let unblock;
  const barrier = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Scan race did not reach both inserts")),
      10000,
    );
    timer.unref();
    unblock = () => {
      clearTimeout(timer);
      resolve();
    };
  });
  const scanKitchens = clients.map((client) =>
    kitchenFor(client, async (sql) => {
      if (sql.includes("INSERT INTO inventory_count_scans")) {
        if (++ready === 2) unblock();
        await barrier;
      }
    }),
  );
  const scanId = randomUUID();
  const scans = await Promise.allSettled(
    scanKitchens.map((k, i) => k.scanContainer(sessions[i], scanId, "FLOUR-1", actor)),
  );
  assert.equal(scans.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(
    scans.find((r) => r.status === "rejected").reason.message,
    /Scan identifier conflict/,
  );
  const winner = sessions[scans.findIndex((r) => r.status === "fulfilled")];
  assert.equal(
    (await kitchens[0].scanContainer(winner.toUpperCase(), scanId, "FLOUR-1", actor)).duplicate,
    true,
  );
  assert.equal(
    (await clients[0].query("SELECT count(*)::int AS n FROM inventory_count_scans")).rows[0].n,
    1,
  );
  const completions = await Promise.allSettled(
    kitchens.map((k) => k.closeCount(winner, actor, "complete")),
  );
  assert.equal(completions.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    (await clients[0].query("SELECT count(*)::int AS n FROM inventory_count_applied")).rows[0].n,
    1,
  );
  assert.equal(
    (
      await clients[0].query(
        "SELECT quantity::int FROM inventory_balances WHERE ingredient_id='flour'",
      )
    ).rows[0].quantity,
    1,
  );

  // Pause a real movement after writing but before commit. The other connection
  // opens and stages a count against the prior stock, then waits on the balance.
  const stale = randomUUID();
  let closing;
  const writer = kitchenFor(clients[0], async (sql) => {
    if (sql !== "COMMIT") return;
    await clients[1].query(
      "INSERT INTO inventory_count_sessions(id,location_id,actor_id,shift_close) VALUES ($1,'kitchen',$2,false)",
      [stale, actor],
    );
    await kitchens[1].saveLooseCount(stale, "flour", "1", "g", actor);
    closing = kitchens[1].closeCount(stale, actor, "complete").then(
      () => null,
      (error) => error,
    );
    await waitForBlock();
  });
  await writer.recordMovement({ ...movement, operation: randomUUID() });
  assert.match((await closing)?.message, /Inventory changed/);
  const preserved = await clients[1].query(
    `SELECT s.status,b.quantity::int,b.updated_at<=s.created_at AS missed_by_timestamp,
     (SELECT count(*)::int FROM inventory_count_applied WHERE session_id=s.id) AS applied,
     (SELECT count(*)::int FROM inventory_transactions WHERE kind='count') AS counts
     FROM inventory_count_sessions s JOIN inventory_balances b USING(location_id)
     WHERE s.id=$1 AND b.ingredient_id='flour'`,
    [stale],
  );
  assert.deepEqual(preserved.rows, [
    { status: "open", quantity: 6, missed_by_timestamp: true, applied: 0, counts: 1 },
  ]);
  assert.equal(await kitchens[1].closeCount(stale, actor, "cancel"), 0);

  const stores = clients.map((client) =>
    listingStore(
      async (text, args) => (await client.query(text, args)).rows,
      "operations",
      "kitchen",
    ),
  );
  const market = {
    name: "Market",
    address: "Park",
    date: "2030-06-05",
    start: "08:00",
    end: "12:00",
  };
  const listing = await stores[0].save(actor, "market", market);
  const edits = await Promise.allSettled(
    stores.map((store, i) =>
      store.save(actor, "market", { ...market, name: "Market " + i }, listing, 1),
    ),
  );
  assert.equal(edits.filter((edit) => edit.status === "fulfilled").length, 1);
  await assert.rejects(
    stores[0].save(actor, "market", market, listing, 1),
    /Access or draft changed/,
  );

  // Confirm the publisher actually waits for the uncommitted account change.
  await clients[0].query("BEGIN");
  await clients[0].query("UPDATE manager_accounts SET active=false WHERE github_id=$1", [actor]);
  const publish = stores[1].change(actor, listing, 2, { reviewed: true }).then(
    () => null,
    (error) => error,
  );
  try {
    await waitForBlock();
  } finally {
    await clients[0].query("COMMIT");
  }
  assert.match((await publish)?.message, /Access or draft changed/);
  assert.deepEqual(
    (
      await clients[0].query(
        "SELECT revision,visible,approval FROM operations.listings WHERE id=$1",
        [listing],
      )
    ).rows,
    [{ revision: 2, visible: false, approval: null }],
  );
  await clients[0].query("UPDATE manager_accounts SET active=true WHERE github_id=$1", [actor]);

  // A revocation that holds the account lock must be observed before any staged write.
  const session = randomUUID();
  await clients[0].query(
    "INSERT INTO inventory_count_sessions(id,location_id,actor_id) VALUES ($1,'kitchen',$2)",
    [session, actor],
  );
  await clients[0].query("BEGIN");
  await clients[0].query("UPDATE manager_accounts SET active=false WHERE github_id=$1", [actor]);
  const denied = assert.rejects(
    kitchens[1].saveLooseCount(session, "flour", "1", "g", actor),
    /Owner is not active/,
  );
  await clients[0].query("COMMIT");
  await denied;
  assert.deepEqual(
    (await clients[0].query("SELECT * FROM inventory_count_manual WHERE session_id=$1", [session]))
      .rows,
    [],
  );
  console.log(
    "PostgreSQL migration, provisioning, movement, scan-conflict, stale count, count completion, listing revision and owner revocation races passed.",
  );
} finally {
  await Promise.all(clients.map((c) => c.end()));
}
