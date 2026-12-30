import type { ModuleCommand } from "@sabersams/culina-admin/registry";
import type { Change } from "@sabersams/culina-kitchen";

// Only the fields of this command may reach adapters, including adapters that consume a whole form.
const fields: Record<Exclude<ModuleCommand, "recipe">, readonly string[]> = {
  ingredient: [
    "intent",
    "id",
    "revision",
    "name",
    "category",
    "description",
    "storage_guidance",
    "allergens",
    "verified",
    "preferred_unit",
    "replace_targets",
    "par",
    "reorder",
  ],
  movement: ["ingredient", "operation", "kind", "unit", "quantity", "reason"],
  unit: ["ingredient", "preferred_unit"],
  barcode: ["barcode", "ingredient_id", "name", "package_quantity", "package_unit"],
  barcodeStatus: ["barcode", "active"],
  start: ["notes"],
  scan: ["session_id", "scan_id", "barcode"],
  undo: ["session_id", "scan_id"],
  loose: ["session_id", "ingredient_id", "quantity", "unit"],
  finish: ["session_id", "mode"],
  supplier: ["id", "name", "contact_name", "email", "phone", "website", "delivery_notes", "notes"],
  supplierStatus: ["id", "active"],
  link: ["supplier_id", "ingredient_id", "supplier_sku"],
  prefer: ["ingredient_id", "supplier_id"],
  order: [
    "id",
    "supplier_id",
    "expected_at",
    "notes",
    "ingredient_id",
    "quantity_ordered",
    "order_unit",
    "unit_price",
  ],
  transition: ["id", "target"],
  adjust: ["action", "confirm", "order_id", "event_id", "receipt_id", "reason"],
  receive: ["order_id", "receipt_id", "reference", "notes", "line_id", "quantity", "price"],
  price: ["id", "ingredient", "date", "quantity", "unit", "dollars", "source"],
  batch: [
    "intent",
    "id",
    "market",
    "marketRevision",
    "product",
    "productRevision",
    "cardRevision",
    "perBatch",
    "grams",
    "samples",
    "prepared",
    "loose",
    "sampled",
    "wasted",
    "remaining",
  ],
  draft: [
    "id",
    "kind",
    "revision",
    "name",
    "address",
    "date",
    "start",
    "end",
    "recipe",
    "category",
    "description",
    "ingredients",
    "crossContact",
    "dietary",
  ],
  publish: ["id", "revision"],
  withdraw: ["id", "revision"],
};
export function validateForm(command: Exclude<ModuleCommand, "recipe">, form: FormData) {
  const repeated =
    command === "order"
      ? ["ingredient_id", "order_unit", "quantity_ordered", "unit_price"]
      : command === "receive"
        ? ["line_id", "quantity", "price"]
        : [];
  const seen = new Set<string>();
  form.forEach((value, key) => {
    const allowed =
      fields[command].includes(key) ||
      (command === "batch" && /^pack[1-9]\d{0,5}$/.test(key)) ||
      (command === "draft" && /^(price|sold)[1-9]\d{0,5}$/.test(key));
    if (!allowed || typeof value !== "string" || (seen.has(key) && !repeated.includes(key)))
      throw Error("Invalid form");
    seen.add(key);
  });
}

export const bodyFields = [
  "name",
  "category",
  "yield",
  "portion",
  "equipment",
  "prep",
  "cook",
  "method",
  "storage",
  "notes",
  "allergenNote",
] as const;
export const lineFields = ["ingredientId", "recipeId", "stage", "label", "amount"] as const;

function record(value: unknown, keys: readonly string[]) {
  if (
    !value ||
    typeof value !== "object" ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    throw Error("Invalid recipe");
  for (const key of Reflect.ownKeys(value)) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || !keys.includes(key) || !field?.enumerable || !("value" in field))
      throw Error("Invalid recipe field");
  }
}
function strings<T>(value: T, fields: readonly (keyof T)[]) {
  for (const key of fields)
    if (Object.hasOwn(value as object, key) && typeof value[key] !== "string")
      throw Error("Invalid text");
}
function list<T>(value: T[], validate: (entry: T) => void) {
  if (
    !Array.isArray(value) ||
    value.length > 100 ||
    Reflect.ownKeys(value).length !== value.length + 1
  )
    throw Error("Invalid recipe list");
  for (let i = 0; i < value.length; i++) {
    const item = Object.getOwnPropertyDescriptor(value, i);
    if (!item?.enumerable || !("value" in item)) throw Error("Invalid recipe item");
    validate(item.value);
  }
}
export function validateChange(input: Change) {
  record(input, ["intent", "id", "revision", "body", "photo"]);
  if (
    !["create", "edit", "archive", "restore"].includes(input.intent) ||
    (input.id !== undefined && typeof input.id !== "string") ||
    (input.revision !== undefined && !Number.isSafeInteger(input.revision)) ||
    (input.photo != null && typeof input.photo !== "string")
  )
    throw Error("Invalid recipe change");
  const { body } = input;
  record(body, [...bodyFields, "steps", "lines"]);
  strings(body, bodyFields);
  if (body.steps !== undefined)
    list(body.steps, (step) => {
      if (typeof step !== "string") throw Error("Invalid step");
    });
  if (body.lines !== undefined)
    list(body.lines, (line) => {
      record(line, lineFields);
      strings(line, lineFields);
    });
}
