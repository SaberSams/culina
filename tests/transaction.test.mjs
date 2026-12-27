import assert from "node:assert/strict";
import { test } from "node:test";
import { withTransaction } from "../packages/kitchen/dist/transaction.js";
import { isDecimal } from "../packages/kitchen/dist/decimal-validation.mjs";

const begin = "BEGIN ISOLATION LEVEL READ COMMITTED";

function fixture(fail = {}) {
  const calls = [];
  const db = {
    pool() {
      calls.push("pool");
      return {
        async connect() {
          calls.push("connect");
          if (fail.connect) throw fail.connect;
          return {
            async query(sql) {
              calls.push(sql);
              if (fail[sql]) throw fail[sql];
              return { rows: [], rowCount: 0 };
            },
            release(discard) {
              calls.push(["release", discard]);
              if (fail.release) throw fail.release;
            },
          };
        },
        async end() {
          calls.push("end");
        },
      };
    },
  };
  return { db, calls };
}
test("transaction commits early returns and always retires the per-operation pool", async () => {
  const { db, calls } = fixture();
  assert.equal(
    await withTransaction(db, async (c) => {
      await c.query("write");
      return "saved";
    }),
    "saved",
  );
  assert.deepEqual(calls, ["pool", "connect", begin, "write", "COMMIT", ["release", false], "end"]);
});
test("failed work or commit rolls back and preserves the original error", async () => {
  for (const stage of ["write", "COMMIT"]) {
    const original = new Error(stage);
    const { db, calls } = fixture({ [stage]: original });
    await assert.rejects(
      withTransaction(db, (c) => c.query("write")),
      (error) => error === original,
    );
    assert.deepEqual(calls, [
      "pool",
      "connect",
      begin,
      "write",
      ...(stage === "COMMIT" ? ["COMMIT"] : []),
      "ROLLBACK",
      ["release", false],
      "end",
    ]);
  }
});
test("a failed connection or BEGIN never leaks a pool or starts work", async () => {
  for (const stage of ["connect", begin]) {
    const original = new Error(stage);
    const { db, calls } = fixture({ [stage]: original });
    await assert.rejects(
      withTransaction(db, () => assert.fail("work started")),
      (error) => error === original,
    );
    assert.deepEqual(calls, [
      "pool",
      "connect",
      ...(stage === begin ? [begin, ["release", true]] : []),
      "end",
    ]);
  }
});
test("rollback failure retains both errors and discards the unsafe connection", async () => {
  const original = new Error("write"),
    rollback = new Error("rollback");
  const { db, calls } = fixture({ write: original, ROLLBACK: rollback });
  await assert.rejects(
    withTransaction(db, (c) => c.query("write")),
    (error) =>
      error instanceof AggregateError &&
      error.errors[0] === original &&
      error.errors[1] === rollback,
  );
  assert.deepEqual(calls, [
    "pool",
    "connect",
    begin,
    "write",
    "ROLLBACK",
    ["release", true],
    "end",
  ]);
});
test("pool ends even when client release throws", async () => {
  const { db, calls } = fixture({ release: new Error("release failed") });
  await assert.rejects(
    withTransaction(db, async () => null),
    /release failed/,
  );
  assert.equal(calls.at(-1), "end");
});
test("decimal validation preserves each domain's range, precision and zero policy", () => {
  for (const value of [
    "NaN",
    "Infinity",
    "-0",
    "-1",
    "+1",
    "1e3",
    "1\n",
    " 1",
    "1 ",
    "",
    ".1",
    "1.",
    1,
    null,
  ]) {
    assert.equal(isDecimal(value, 10, 6), false, String(value));
  }
  assert.equal(isDecimal("9999999999.999999", 10, 6), true);
  assert.equal(isDecimal("10000000000", 10, 6), false);
  assert.equal(isDecimal("0.0000001", 10, 6), false);
  assert.equal(isDecimal("0.000000", 10, 6, false), false);
  assert.equal(isDecimal("0.000001", 10, 6, false), true);
  assert.equal(isDecimal("0", 10, 6), true);
  assert.equal(isDecimal("999999999.999", 9, 3, false), true);
  assert.equal(isDecimal("9999999999", 9, 3, false), false);
  assert.equal(isDecimal("1.0001", 9, 3), false);
  assert.equal(isDecimal("1.0001", 9, 4), true);
});
