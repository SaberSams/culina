/** Converts display and purchasing units to grams, liters or individual units. */
// Canonical inventory: mass=g, volume=L, count=each. US liquid measures are US customary.
export const UNIT_FACTORS = Object.freeze({
  g: { dimension: "mass", factor: "1" },
  kg: { dimension: "mass", factor: "1000" },
  oz: { dimension: "mass", factor: "28.349523125" },
  lb: { dimension: "mass", factor: "453.59237" },
  L: { dimension: "volume", factor: "1" },
  mL: { dimension: "volume", factor: "0.001" },
  "fl oz": { dimension: "volume", factor: "0.0295735295625" },
  cup: { dimension: "volume", factor: "0.2365882365" },
  pint: { dimension: "volume", factor: "0.473176473" },
  quart: { dimension: "volume", factor: "0.946352946" },
  gallon: { dimension: "volume", factor: "3.785411784" },
  each: { dimension: "count", factor: "1" },
  piece: { dimension: "count", factor: "1" },
  "14 oz can": { dimension: "count", factor: "1" },
  "12 oz can": { dimension: "count", factor: "1" },
});
export function unitDefinition(unit) {
  const d = UNIT_FACTORS[unit];
  if (!d) throw new Error("Unsupported unit: " + String(unit));
  return d;
}
export function compatibleUnits(unit, preferred, packageUnit = null) {
  const d = unitDefinition(unit).dimension;
  return Object.keys(UNIT_FACTORS).filter(
    (x) =>
      unitDefinition(x).dimension === d &&
      (d !== "count" || x === "each" || x === preferred || x === packageUnit),
  );
}
export function assertCompatible(unit, canonical, preferred, packageUnit = null) {
  if (!compatibleUnits(canonical, preferred, packageUnit).includes(unit))
    throw new Error("Unit is incompatible with ingredient measurement.");
  return unitDefinition(unit).factor;
}
export function formatQuantity(base, unit) {
  if (base === null || base === undefined || base === "") return "Not counted";
  const factor = Number(unitDefinition(unit).factor);
  const amount = Number(base) / factor;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(amount);
}
