import type { KitchenSettings } from "./driver.js";
export type * from "./driver.js";
import { createIngredients } from "./ingredients.js";
export { IngredientError, type IngredientRow } from "./ingredients.js";
import { createBarcodeCounts } from "./barcode-counts.js";
export {
  type ProductBarcode,
  type CountIngredient,
  type CountSession,
  type ScanRow,
  type ManualRow,
  type CountTotal,
  type CountDetail,
} from "./barcode-counts.js";
import { createInventory } from "./inventory.js";
export { type Balance, type Movement } from "./inventory.js";
import { createPurchaseOrders } from "./purchase-orders.js";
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
} from "./purchase-orders.js";
import { createReceiving } from "./receiving.js";
export { type Adjustment } from "./receiving.js";
import { createRecipes } from "./recipes.js";
export { type Line, type Body, type Card, type Change, RecipeError } from "./recipes.js";
import { createSuppliers } from "./suppliers.js";
export { type Supplier, type SupplierCatalogItem } from "./suppliers.js";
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
