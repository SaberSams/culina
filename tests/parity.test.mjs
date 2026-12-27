import test from "node:test";
import assert from "node:assert/strict";
import * as legacy from "./fixtures/legacy.mjs";
import * as units from "../packages/core/dist/units.js";

const names = Object.keys(legacy.UNIT_FACTORS);
test("legacy factors, order, dimensions and exact string types", () => {
  assert.equal(names.length, 15);
  assert.deepEqual(Object.keys(units.UNIT_FACTORS), names);
  for (const name of names) {
    assert.deepEqual(units.unitDefinition(name), legacy.unitDefinition(name));
    assert.ok(Object.isFrozen(units.unitDefinition(name)));
  }
});

test("all 225 pairs against original compatibility and error behavior", () => {
  for (const base of names) {
    for (const selected of names) {
      const allowed = legacy.compatibleUnits(base, base);
      assert.deepEqual(units.compatibleUnits(base, base), allowed);
      const args = [selected, base, base];
      if (allowed.includes(selected))
        assert.equal(units.assertCompatible(...args), legacy.assertCompatible(...args));
      else
        assert.throws(() => units.assertCompatible(...args), {
          message: "Unit is incompatible with ingredient measurement.",
        });
    }
  }
});
test("count packages require an explicit match and never imply weight", () => {
  for (const preferred of names) {
    for (const pack of [null, ...names]) {
      assert.deepEqual(
        units.compatibleUnits("each", preferred, pack),
        legacy.compatibleUnits("each", preferred, pack),
      );
    }
  }
  assert.throws(() => units.assertCompatible("14 oz can", "g", "oz"), /incompatible/);
  assert.equal(units.toBaseQuantity("3", "14 oz can"), "3");
});
test("display retains legacy unknown, zero, rounding and grouping behavior", () => {
  for (const unit of names)
    for (const base of [
      null,
      undefined,
      "",
      0,
      "0",
      "-3.125",
      "0.0005",
      "12345.67891",
      "907.18474",
    ]) {
      assert.equal(units.formatQuantity(base, unit), legacy.formatQuantity(base, unit));
    }
});
test("unknown units and inherited object names cannot become definitions", () => {
  for (const key of ["constructor", "toString", "__proto__", "ml", "G", ["kg"], null])
    assert.throws(() => units.unitDefinition(key), /Unsupported unit/);
});
test("decimal measurements remain exact through multiplication", () => {
  for (const name of names)
    assert.equal(units.toBaseQuantity("1", name), legacy.UNIT_FACTORS[name].factor);
  assert.equal(units.toBaseQuantity("128", "fl oz"), "3.785411784");
  assert.equal(units.toBaseQuantity("-0.005", "mL"), "-0.000005");
  assert.equal(units.toBaseQuantity("0.00", "lb"), "0");
  assert.equal(units.toBaseQuantity("9007199254740993.05", "kg"), "9007199254740993050");
  for (const bad of [1, "", "1e2", "1/2", "NaN", "1.2.3", "1".repeat(129)])
    assert.throws(() => units.toBaseQuantity(bad, "g"), RangeError);
});
