// Exercise the exported starter in its own process against the disposable CI database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [, , role, actor] = process.argv;
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, process.env.CULINA_CI_PORT);
assert.match(url.pathname, /^\/starter_[a-f0-9]{12}_\d+$/);
assert.equal(role, url.pathname.slice(1) + "_rt");
assert.equal(process.env.MIGRATION_DATABASE_URL, undefined);

const { storage } = await import(pathToFileURL(resolve("lib/runtime.ts")).href);
const { readConfiguration, editConfiguration, ConfigurationConflict } = await import(
  pathToFileURL(resolve("lib/configuration.ts")).href
);
const instance = await storage();
const { pool, kitchen, run } = instance;
try {
  assert.deepEqual(await run("SELECT current_user AS role"), [{ role }]);
  const move = (kind, quantity) =>
    kitchen.recordMovement({
      ingredient: "sample-grain",
      actor,
      operation: randomUUID(),
      kind,
      quantity,
      unit: "g",
      reason: "Starter pool check",
    });
  await move("receive", "100");
  await move("use", "50");
  await assert.rejects(move("use", "3000"), /Movement rejected/);
  assert.equal(pool.idleCount, pool.totalCount);
  assert.equal(await storage(), instance);
  // Repointing a warm worker must never serve an adapter for its former installation.
  const id = process.env.CULINA_INSTALLATION_ID;
  process.env.CULINA_INSTALLATION_ID = randomUUID();
  try {
    await assert.rejects(storage(), /Installation unavailable/);
  } finally {
    process.env.CULINA_INSTALLATION_ID = id;
  }
  const original = process.env.DATABASE_URL;
  const changed = new URL(original);
  changed.pathname += "_other";
  process.env.DATABASE_URL = changed.href;
  try {
    await assert.rejects(storage(), /Restart the host/);
  } finally {
    process.env.DATABASE_URL = original;
  }
  assert.equal(await storage(), instance);
  const { balances, history } = await kitchen.inventoryDetails();
  assert.equal(Number(balances[0].quantity), 2550);
  assert.deepEqual(
    history.map((row) => [row.kind, Number(row.quantity_delta)]),
    [
      ["use", -50],
      ["receive", 100],
    ],
  );

  // Force both restricted PostgreSQL sessions to reach the compare-and-swap
  // before releasing either. This also exercises the real pooled transaction adapter.
  const current = await readConfiguration(pool);
  const ready = Promise.withResolvers();
  let waiting = 0,
    refreshed = 0;
  const db = {
    transaction: (work) =>
      instance.db.transaction((tx) =>
        work({
          ...tx,
          async query(sql, values) {
            if (sql.includes("UPDATE culina_config.business_settings")) {
              if (++waiting === 2) ready.resolve();
              await ready.promise;
            }
            return tx.query(sql, values);
          },
        }),
      ),
  };
  const edit = {
    db,
    verifySession: async () => ({ provider: "github", subject: actor }),
    invalidate: async () => {
      assert.equal((await readConfiguration(pool)).revision, 2);
      refreshed++;
    },
  };
  const selections = [
    ["overview", "production"],
    ["overview", "production", "recipes"],
  ];
  const results = await Promise.allSettled(
    ["First", "Second"].map((description, index) =>
      editConfiguration(edit, current.revision, {
        ...current.settings,
        name: "Updated " + current.settings.name,
        enabledModules: selections[index],
        website: { description },
      }),
    ),
  );
  assert.equal(waiting, 2);
  const winner = results.findIndex((result) => result.status === "fulfilled");
  assert.ok(winner >= 0);
  assert.deepEqual(results[winner].value, { revision: 2, refreshed: true });
  assert.ok(results[1 - winner].reason instanceof ConfigurationConflict);
  assert.equal(refreshed, 1);
  const latest = await storage();
  assert.notEqual(latest, instance);
  assert.equal(latest.pool, pool);
  assert.equal(latest.config.description, ["First", "Second"][winner]);
  assert.equal(latest.config.name, "Updated " + instance.config.name);
  assert.deepEqual(latest.config.plan.modules, selections[winner]);
  assert.deepEqual(await latest.publicView(), { products: [], markets: [] });
  const { markets, choices } = await latest.services.production.options();
  assert.equal(markets.length, 1);
  assert.equal(choices.length, 1);
  assert.deepEqual(
    await run(
      "SELECT snapshot->'enabledModules' AS modules FROM culina_config.configuration_audit WHERE revision=2",
    ),
    [{ modules: selections[winner] }],
  );
  console.log("Concurrent configuration edits committed exactly one audited revision.");
} finally {
  await pool.end();
}
