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
  const { balances, history } = await kitchen.inventoryDetails();
  assert.equal(Number(balances[0].quantity), 2550);
  assert.deepEqual(
    history.map((row) => [row.kind, Number(row.quantity_delta)]),
    [
      ["use", -50],
      ["receive", 100],
    ],
  );
} finally {
  await pool.end();
}
