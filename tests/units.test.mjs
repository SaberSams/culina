import test from "node:test";
import assert from "node:assert/strict";
import { canonicalUnit } from "../packages/core/dist/units.js";

for (const [dimension, unit] of Object.entries({ mass: "g", volume: "L", count: "each" })) {
  test("base unit for " + dimension, () => assert.equal(canonicalUnit(dimension), unit));
}
test("rejects malformed, unknown and inherited properties", () => {
  for (const value of [
    null,
    undefined,
    ["mass"],
    "Mass",
    "length",
    "",
    "constructor",
    "__proto__",
    "toString",
  ]) {
    assert.throws(() => canonicalUnit(value), RangeError);
  }
});
