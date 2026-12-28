import type {
  Card,
  CountDetail,
  CountIngredient,
  IngredientRow,
  OrderDetail,
  OrderOptions,
  createKitchen,
} from "@sabersams/culina-kitchen";
import { bodyFields, lineFields } from "./module-input.js";

type Loaded<K extends keyof ReturnType<typeof createKitchen>> = Awaited<
  ReturnType<ReturnType<typeof createKitchen>[K]>
>;

// React serializes props even when a field is never displayed. Project at the server boundary.
function pick<T, K extends keyof T>(row: T, ...keys: K[]): Pick<T, K> {
  const view = {} as Pick<T, K>;
  for (const key of keys) view[key] = row[key];
  return view;
}
export function cardView(card: Card): Card {
  const { body } = card;
  return {
    ...pick(card, "id", "reference", "revision", "archived", "has_photo"),
    body: {
      ...pick(body, ...bodyFields),
      steps: [...body.steps],
      lines: body.lines.map((line) => pick(line, ...lineFields)),
    },
  };
}
export function recipeIngredient(row: IngredientRow, inventory: boolean) {
  return {
    ...pick(
      row,
      "id",
      "name",
      "category",
      "archived",
      "allergens_verified",
      "unit",
      "preferred_unit",
    ),
    allergens: [...row.allergens],
    packages: inventory ? row.packages : null,
    quantity: inventory ? row.quantity : null,
    suppliers: null,
  };
}
export function ingredientView(row: IngredientRow): IngredientRow {
  return {
    ...pick(
      row,
      "id",
      "name",
      "category",
      "description",
      "storage_guidance",
      "allergens_verified",
      "archived",
      "revision",
      "unit",
      "preferred_unit",
      "package_unit",
      "par",
      "reorder",
      "quantity",
      "packages",
    ),
    allergens: [...row.allergens],
    suppliers: null,
  };
}
export function inventoryView(data: Loaded<"inventoryDetails">) {
  return {
    balances: data.balances.map((r) =>
      pick(
        r,
        "ingredient_id",
        "name",
        "unit",
        "preferred_unit",
        "package_unit",
        "location_id",
        "quantity",
        "updated_at",
      ),
    ),
    history: data.history.map((r) =>
      pick(
        r,
        "id",
        "name",
        "unit",
        "location_id",
        "kind",
        "quantity_delta",
        "quantity_after",
        "quantity_before",
        "entered_quantity",
        "entered_unit",
        "preferred_unit",
        "reason",
        "created_at",
      ),
    ),
  };
}
export function countIngredient(row: CountIngredient) {
  return pick(row, "id", "name", "unit", "preferred_unit", "package_unit");
}
export function barcodeView(data: Loaded<"barcodeCatalog">) {
  return {
    ingredients: data.ingredients.map(countIngredient),
    products: data.products.map((r) =>
      pick(
        r,
        "barcode",
        "ingredient_id",
        "ingredient_name",
        "name",
        "package_quantity",
        "package_unit",
        "active",
      ),
    ),
  };
}
export function countView(data: CountDetail) {
  return {
    session: pick(data.session, "id", "location_name", "status", "shift_close"),
    scans: data.scans.map((r) =>
      pick(
        r,
        "id",
        "barcode",
        "ingredient_id",
        "ingredient_name",
        "package_quantity",
        "package_unit",
        "quantity_base",
        "scanned_at",
        "reversed_at",
      ),
    ),
    manual: data.manual.map((r) =>
      pick(r, "ingredient_id", "entered_quantity", "entered_unit", "quantity_base"),
    ),
    totals: data.totals.map((r) =>
      pick(
        r,
        "ingredient_id",
        "ingredient_name",
        "unit",
        "preferred_unit",
        "total_base",
        "containers",
        "has_manual",
        "current_base",
      ),
    ),
  };
}
export function supplierView(data: Loaded<"supplierDirectory">) {
  return {
    suppliers: data.suppliers.map((r) =>
      pick(
        r,
        "id",
        "name",
        "contact_name",
        "email",
        "phone",
        "website",
        "delivery_notes",
        "notes",
        "active",
        "created_at",
        "updated_at",
      ),
    ),
    ingredients: data.ingredients.map((r) =>
      pick(r, "id", "name", "unit", "preferred_supplier_id", "preferred_supplier_name"),
    ),
  };
}
export function orderView(detail: OrderDetail) {
  return {
    order: pick(detail.order, "id", "supplier_id", "status", "expected_at", "notes"),
    items: detail.items.map((r) =>
      pick(
        r,
        "id",
        "ingredient_id",
        "ingredient_name",
        "unit",
        "quantity_ordered",
        "quantity_received",
        "unit_price",
        "currency_code",
      ),
    ),
  };
}
export function orderOptions(data: OrderOptions) {
  return {
    suppliers: data.suppliers.map((r) => pick(r, "id", "name", "active")),
    ingredients: data.ingredients.map((r) =>
      pick(
        r,
        "supplier_id",
        "ingredient_id",
        "name",
        "unit",
        "preferred_unit",
        "package_unit",
        "supplier_sku",
      ),
    ),
  };
}
