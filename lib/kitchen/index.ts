import type { KitchenSettings } from "./driver.ts";
export type * from "./driver.ts";
import { createIngredients } from "./ingredients.ts";
export { IngredientError, type IngredientRow } from "./ingredients.ts";
import { createBarcodeCounts } from "./barcode-counts.ts";
export {
  type ProductBarcode,
  type CountIngredient,
  type CountSession,
  type ScanRow,
  type ManualRow,
  type CountTotal,
  type CountDetail,
} from "./barcode-counts.ts";
import { createInventory } from "./inventory.ts";
export { type Balance, type Movement } from "./inventory.ts";
import { createPurchaseOrders } from "./purchase-orders.ts";
export {
  type OrderStatus,
  type OrderSummary,
  type OrderLine,
  type OrderEvent,
  type OrderSupplier,
  type OrderIngredient,
  type OrderOptions,
  type OrderDetail,
  type OrderDraft,
} from "./purchase-orders.ts";
import { createReceiving } from "./receiving.ts";
export { type Adjustment } from "./receiving.ts";
import { createRecipes } from "./recipes.ts";
export { type Line, type Body, type Card, type Change, RecipeError } from "./recipes.ts";
import { createSuppliers } from "./suppliers.ts";
export { type Supplier, type SupplierCatalogItem } from "./suppliers.ts";
export function createKitchen(input: KitchenSettings) {
  const { locationId, categories, recipeLock = 1129663561 } = input;
  if (!/^[a-z][a-z0-9_-]{0,62}$/.test(locationId)) throw Error("Invalid stock location");
  if (!Number.isInteger(recipeLock) || recipeLock < 1 || recipeLock > 2147483647)
    throw Error("Invalid lock key");
  const prefixes = new Set<string>();
  if (!categories.length) throw Error("Missing recipe categories");
  for (const category of categories) {
    const key = category.slice(0, 1).toUpperCase();
    if (!/^[a-zA-Z]/.test(category) || category.trim() !== category || prefixes.has(key))
      throw Error("Invalid or conflicting recipe category prefix");
    prefixes.add(key);
  }
  const countPolicy = input.countPolicy ?? "shift";
  if (countPolicy !== "shift" && countPolicy !== "physical") throw Error("Unknown count policy");
  const settings = {
    countPolicy,
    db: input.db,
    locationId,
    categories: [...categories],
    recipeLock,
  };
  return Object.freeze({
    ...createIngredients(settings),
    ...createBarcodeCounts(settings),
    ...createInventory(settings),
    ...createPurchaseOrders(settings),
    ...createReceiving(settings),
    ...createRecipes(settings),
    ...createSuppliers(settings),
  });
}
