/** Base units used for storing stock. */
const baseUnits = Object.freeze({ mass: "g", volume: "L", count: "each" } as const);
export type Dimension = keyof typeof baseUnits;
export type CanonicalUnit = (typeof baseUnits)[Dimension];

/** Reject unknown keys even when called from untyped JavaScript. */
export function canonicalUnit<D extends Dimension>(dimension: D): (typeof baseUnits)[D] {
  if (typeof dimension !== "string" || !Object.hasOwn(baseUnits, dimension)) {
    throw new RangeError("Unsupported measurement dimension");
  }
  return baseUnits[dimension];
}

// Exact strings for PostgreSQL numeric operations. US customary liquid measures.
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
} as const satisfies Record<string, { dimension: Dimension; factor: string }>);
export type Unit = keyof typeof UNIT_FACTORS;
export type UnitDefinition = (typeof UNIT_FACTORS)[Unit];
const names = Object.keys(UNIT_FACTORS) as Unit[];
for (const key of names) Object.freeze(UNIT_FACTORS[key]);

export function unitDefinition(unit: string): UnitDefinition {
  if (typeof unit !== "string" || !Object.hasOwn(UNIT_FACTORS, unit))
    throw new Error("Unsupported unit: " + String(unit));
  return UNIT_FACTORS[unit as Unit];
}

export function compatibleUnits(
  unit: string,
  preferred?: string | null,
  packageUnit: string | null = null,
): string[] {
  const { dimension } = unitDefinition(unit);
  return names.filter(
    (key) =>
      UNIT_FACTORS[key].dimension === dimension &&
      (dimension !== "count" || key === "each" || key === preferred || key === packageUnit),
  );
}

/** Return an exact multiplier for a compatible stock movement. */
export function assertCompatible(
  unit: string,
  canonical: string,
  preferred?: string | null,
  packageUnit: string | null = null,
): string {
  if (!compatibleUnits(canonical, preferred, packageUnit).includes(unit))
    throw new Error("Unit is incompatible with ingredient measurement.");
  return unitDefinition(unit).factor;
}

const display = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
export function formatQuantity(base: number | string | null | undefined, unit: string): string {
  if (base === null || base === undefined || base === "") return "Not counted";
  return display.format(Number(base) / Number(unitDefinition(unit).factor));
}

/** Multiply decimal quantities exactly, without rounding them for display. */
export function toBaseQuantity(quantity: string, unit: string): string {
  const { factor } = unitDefinition(unit);
  if (typeof quantity !== "string" || quantity.length > 128 || !/^-?\d+(?:\.\d+)?$/.test(quantity))
    throw new RangeError("Expected a signed or unsigned decimal string");
  const scale = (quantity.split(".")[1]?.length ?? 0) + (factor.split(".")[1]?.length ?? 0);
  const product = BigInt(quantity.replace(".", "")) * BigInt(factor.replace(".", ""));
  if (!scale || product === 0n) return product.toString();
  const digits = (product < 0n ? -product : product).toString().padStart(scale + 1, "0");
  const fraction = digits.slice(-scale).replace(/0+$/, "");
  return (product < 0n ? "-" : "") + digits.slice(0, -scale) + (fraction ? "." + fraction : "");
}
