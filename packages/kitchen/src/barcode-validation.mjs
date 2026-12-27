import { isDecimal } from "./decimal-validation.mjs";
/** Validates scanner codes, package descriptions, quantities and measurement units. */
import { assertCompatible } from "@sabersams/culina-core/units";
export function barcodeText(v) {
  const code = String(v ?? "").trim();
  if (!/^[A-Za-z0-9._-]{4,80}$/.test(code))
    throw new Error("Barcode must contain 4–80 letters, digits, dots, underscores or hyphens.");
  return code;
}
export function packageDetails(raw) {
  const barcode = barcodeText(raw.barcode);
  const ingredient = String(raw.ingredient_id ?? "").trim();
  if (!ingredient || ingredient.length > 200) throw new Error("Select an ingredient.");
  const name = String(raw.name ?? "").trim();
  if (!name || name.length > 120)
    throw new Error("Enter a package description (max 120 characters).");
  const package_unit = String(raw.package_unit ?? "").trim();
  const quantity = String(raw.package_quantity ?? "").trim();
  if (!isDecimal(quantity, 10, 6, false))
    throw new Error("Package quantity must be positive (up to 6 decimals).");
  return { barcode, ingredient_id: ingredient, name, package_unit, package_quantity: quantity };
}
export function checkPackageUnit(pkg, ingredient) {
  return assertCompatible(
    pkg.package_unit,
    ingredient.unit,
    ingredient.preferred_unit,
    ingredient.package_unit ?? null,
  );
}
