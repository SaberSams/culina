import { isDecimal } from "./decimal-validation.mjs";
/** Parses order identifiers, dates, quantities and price precision before database writes. */
const uuidPattern = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
export function orderId(value) {
  const id = String(value ?? "").trim();
  if (!uuidPattern.test(id)) throw new Error("Invalid purchase order identifier.");
  return id;
}
/** Pass the trusted kitchen location when validating an order on the server. */
export function validateOrder(raw, locationId = raw.destination_location_id) {
  const supplier_id = orderId(raw.supplier_id);
  if (
    typeof locationId !== "string" ||
    !/^[a-z][a-z0-9_-]{0,62}$/.test(locationId) ||
    (raw.destination_location_id != null && raw.destination_location_id !== locationId)
  )
    throw new Error("Invalid delivery destination (stock location).");
  const destination_location_id = locationId;
  const expected_at = String(raw.expected_at ?? "").trim();
  if (
    expected_at &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(expected_at) ||
      !Number.isFinite(Date.parse(expected_at + "T00:00:00Z")) ||
      new Date(expected_at + "T00:00:00Z").toISOString().slice(0, 10) !== expected_at)
  )
    throw new Error("Invalid delivery date.");
  const notes = String(raw.notes ?? "").trim();
  if (notes.length > 2000) throw new Error("Notes must be 2000 characters or fewer.");
  const rows = Array.isArray(raw.items) ? raw.items : [];
  if (rows.length > 40) throw new Error("Maximum 40 line items per purchase order.");
  const seen = new Set();
  const items = rows.map((row) => {
    const ingredient_id = String(row.ingredient_id ?? "").trim();
    const quantity_ordered = String(row.quantity_ordered ?? "").trim();
    const unit_price = String(row.unit_price ?? "").trim();
    const order_unit = String(row.order_unit ?? "").trim();
    if (!order_unit || order_unit.length > 30) throw new Error("Select a unit for every line.");
    if (!ingredient_id || ingredient_id.length > 200) throw new Error("Select a valid ingredient.");
    if (seen.has(ingredient_id)) throw new Error("Each ingredient can appear only once.");
    seen.add(ingredient_id);
    if (!isDecimal(quantity_ordered, 9, 3, false))
      throw new Error("Quantity must be positive with up to 3 decimals.");
    if (unit_price !== "" && !isDecimal(unit_price, 9, 4))
      throw new Error("Unit price must be non-negative with up to 4 decimals.");
    return { ingredient_id, quantity_ordered, unit_price: unit_price || null, order_unit };
  });
  return { supplier_id, destination_location_id, expected_at: expected_at || null, notes, items };
}
