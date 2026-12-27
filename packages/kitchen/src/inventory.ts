import { withTransaction, requireActiveOwner, requireStockLocation } from "./transaction.js";
import { assertCompatible } from "@sabersams/culina-core/units";
import { assertInventoryQuantity } from "./inventory-validation.js";
import type { KitchenSettings } from "./driver.js";
/** Reads inventory history and records stock changes and ledger entries for the configured location. */

export type Balance = {
  ingredient_id: string;
  name: string;
  unit: string;
  preferred_unit: string;
  package_unit: string | null;
  location_id: string;
  quantity: string | null;
  updated_at: string;
};
export type Movement = {
  id: string;
  name: string;
  unit: string;
  location_id: string;
  actor_id: string;
  kind: string;
  quantity_delta: string;
  quantity_after: string;
  quantity_before: string | null;
  entered_quantity: string | null;
  entered_unit: string | null;
  preferred_unit: string;
  reason: string;
  created_at: string;
};
export function createInventory({ db, locationId }: KitchenSettings) {
  async function inventoryDetails(): Promise<{
    balances: Balance[];
    history: Movement[];
  }> {
    const sql = db.sql();
    const [balances, history] = await sql.transaction([
      sql`SELECT b.ingredient_id,i.name,i.unit,i.preferred_unit,i.package_unit,b.location_id,b.quantity::text,b.updated_at::text FROM inventory_balances b JOIN ingredient_catalog i ON i.id=b.ingredient_id JOIN locations l ON l.id=b.location_id WHERE l.id=${locationId} AND l.active AND NOT i.archived ORDER BY i.name,l.name`,
      sql`SELECT t.id::text,i.name,i.unit,i.preferred_unit,t.location_id,t.actor_id,t.kind,t.quantity_delta::text,t.quantity_after::text,t.quantity_before::text,t.entered_quantity::text,t.entered_unit,t.reason,t.created_at::text FROM inventory_transactions t JOIN ingredient_catalog i ON i.id=t.ingredient_id ORDER BY t.id DESC LIMIT 100`,
    ]);
    return {
      balances: balances as Balance[],
      history: history as Movement[],
    };
  }
  async function recordMovement(input: {
    ingredient: string;
    kind: string;
    quantity: string;
    unit: string;
    reason: string;
    actor: string;
    /** One UUID per logical movement, reused across retries. */
    operation: string;
  }) {
    if (!["count", "adjust", "receive", "use", "waste"].includes(input.kind))
      throw new Error("Unsupported stock movement.");
    const { ingredient, actor, kind, quantity, unit, reason, operation } = input;
    assertInventoryQuantity(quantity, kind === "count" || kind === "adjust");
    if (!operation) throw new Error("A movement operation UUID is required.");
    await withTransaction(db, async (c) => {
      await requireActiveOwner(c, actor);
      // Normalize UUID spellings before locking. A separate statement after the wait
      // sees the winner's commit. Hash collisions only serialize unrelated requests.
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text, 0))", [
        operation,
      ]);
      const prior = await c.query(
        `SELECT ingredient_id=$2 AND location_id=$3 AND actor_id=$4 AND kind=$5
                  AND entered_quantity=$6::numeric AND entered_unit=$7 AND reason=$8 AS matches
           FROM inventory_transactions WHERE operation_id=$1::uuid LIMIT 2`,
        [operation, ingredient, locationId, actor, kind, quantity, unit, reason],
      );
      if (prior.rows.length) {
        if (prior.rows.length !== 1 || !prior.rows[0]!.matches)
          throw new Error("Movement operation already used with different or ambiguous details.");
        return;
      }

      await requireStockLocation(c, locationId);

      const catalog = await c.query(
        "SELECT unit,preferred_unit,package_unit FROM ingredient_catalog WHERE id=$1 AND NOT archived FOR SHARE",
        [ingredient],
      );
      const item = catalog.rows[0];
      if (!item) throw new Error("Ingredient not found.");
      const factor = assertCompatible(unit, item.unit, item.preferred_unit, item.package_unit);
      const result = await c.query(
        `WITH source AS MATERIALIZED (
             SELECT quantity AS previous FROM inventory_balances
             WHERE ingredient_id=$1 AND location_id=$2 FOR UPDATE
           ), changes AS (
             SELECT previous, CASE WHEN $3 IN ('count','adjust') THEN $4::numeric*$5::numeric
               WHEN $3='receive' THEN previous+$4::numeric*$5::numeric
               ELSE previous-$4::numeric*$5::numeric END AS next
             FROM source WHERE $3='count' OR previous IS NOT NULL
           ), updated AS (
             UPDATE inventory_balances b SET quantity=c.next,updated_at=now() FROM changes c
             WHERE b.ingredient_id=$1 AND b.location_id=$2 AND c.next>=0
             RETURNING b.quantity,c.previous
           )
           INSERT INTO inventory_transactions(ingredient_id,location_id,actor_id,kind,quantity_delta,
             quantity_after,quantity_before,reason,operation_id,entered_quantity,entered_unit)
           SELECT $1,$2,$6,$3,quantity-coalesce(previous,0),quantity,previous,$7,$8::uuid,$4::numeric,$9
           FROM updated RETURNING id`,
        [ingredient, locationId, kind, quantity, factor, actor, reason, operation, unit],
      );
      if (result.rowCount !== 1)
        throw new Error("Movement rejected: count stock first, check available quantity.");
    });
  }

  return { inventoryDetails, recordMovement };
}
