import { isDecimal } from "./decimal-validation.mjs";
import { withTransaction, requireActiveOwner } from "./transaction.js";
import { assertCompatible, UNIT_FACTORS } from "@sabersams/culina-core/units";
import { randomUUID } from "node:crypto";
import type { KitchenSettings, PoolClient } from "./driver.js";
/** Applies deliveries and corrections atomically and calculates purchasing reports. */

// Serialize all mutations on the parent order before touching its lines or inventory.
export type Adjustment = {
  id: string;
  receipt: string | null;
  actor: string;
  reason: string;
  /** Latest event the owner reviewed. Omit for existing direct callers. */
  expectedEventId?: string;
};
export function createReceiving({ db, locationId }: KitchenSettings) {
  async function withOrder(
    input: { actor: string; id: string },
    work: (c: PoolClient, status: string, location: string) => Promise<void>,
  ) {
    await withTransaction(db, async (c) => {
      await requireActiveOwner(c, input.actor);
      const order = await c.query(
        "SELECT status,destination_location_id FROM purchase_orders WHERE id=$1::uuid FOR UPDATE",
        [input.id],
      );
      if (!order.rowCount) throw new Error("Order not found.");
      if (order.rows[0]!.destination_location_id !== locationId)
        throw new Error("Orders for another location are read-only.");
      await work(c, order.rows[0]!.status, order.rows[0]!.destination_location_id);
    });
  }

  async function receiveOrder(input: {
    id: string;
    receipt: string;
    actor: string;
    reference: string;
    notes: string;
    lines: { id: string; quantity: string; price: string | null }[];
  }) {
    if (!input.lines.length || input.lines.some((line) => !isDecimal(line.quantity, 11, 3, false)))
      throw new Error("Invalid received quantities.");
    if (input.lines.some((line) => line.price !== null && !isDecimal(line.price, 9, 4)))
      throw new Error("Invalid unit price.");

    await withOrder(input, async (c, status, location) => {
      const prior = await c.query(
        `SELECT r.reference,r.notes,a.id IS NOT NULL AS active FROM purchase_receipts r
       LEFT JOIN active_purchase_receipts a ON a.id=r.id WHERE r.id=$1 AND r.purchase_order_id=$2`,
        [input.receipt, input.id],
      );
      if (prior.rowCount) {
        // An exact retry is safe. A stale form with different contents needs a fresh receipt ID.
        const original = prior.rows[0]!;
        const saved = await c.query(
          `SELECT li.order_item_id::text AS id,li.quantity_ordered_unit AS qty,li.unit_price,p.unit_price AS ordered_price
        FROM purchase_receipt_items li JOIN purchase_order_items p ON p.id=li.order_item_id
        WHERE li.receipt_id=$1`,
          [input.receipt],
        );
        const sameLines =
          saved.rows.length === input.lines.length &&
          saved.rows.every((row) => {
            const line = input.lines.find((entry) => entry.id === row.id);
            const price = line?.price ?? row.ordered_price;
            return (
              line &&
              Number(line.quantity) === Number(row.qty) &&
              (price === null
                ? row.unit_price === null
                : row.unit_price !== null && Number(price) === Number(row.unit_price))
            );
          });
        if (
          !original.active ||
          !sameLines ||
          original.reference !== input.reference ||
          original.notes !== input.notes
        )
          throw new Error("Reload the order before recording another delivery.");
        return;
      }
      if (!["submitted", "partially_received"].includes(status))
        throw new Error("Order cannot receive deliveries.");
      const reference = await c.query(
        "SELECT 1 FROM purchase_receipts WHERE purchase_order_id=$1 AND reference=$2",
        [input.id, input.reference],
      );
      if (reference.rowCount)
        throw new Error(
          "This reference has already been used. Review delivery history before recording another receipt.",
        );
      const active = await c.query("SELECT 1 FROM locations WHERE id=$1 AND active", [location]);
      if (!active.rowCount) throw new Error("Destination inactive.");
      await c.query(
        "INSERT INTO purchase_receipts(id,purchase_order_id,actor_id,reference,notes) VALUES($1,$2,$3,$4,$5)",
        [input.receipt, input.id, input.actor, input.reference, input.notes],
      );
      const lines = await c.query(
        `SELECT p.id::text,p.ingredient_id,p.order_unit,p.unit_price,i.unit,i.preferred_unit,i.package_unit
      FROM purchase_order_items p JOIN ingredient_catalog i ON i.id=p.ingredient_id
      WHERE p.purchase_order_id=$1 ORDER BY p.ingredient_id`,
        [input.id],
      );
      const requested = new Map(input.lines.map((x) => [x.id, x]));
      if (
        requested.size !== input.lines.length ||
        input.lines.some((x) => !lines.rows.some((y) => y.id === x.id))
      )
        throw new Error("Invalid receipt lines.");
      for (const line of lines.rows) {
        const entry = requested.get(line.id);
        if (!entry) continue;
        const factor = assertCompatible(
          line.order_unit,
          line.unit,
          line.preferred_unit,
          line.package_unit,
        );
        const updated = await c.query(
          `UPDATE purchase_order_items SET quantity_received=quantity_received+$1::numeric
        WHERE id=$2 AND quantity_received+$1::numeric<=quantity_ordered RETURNING id`,
          [entry.quantity, line.id],
        );
        if (!updated.rowCount) throw new Error("Delivery exceeds remaining ordered quantity.");
        const balance = await c.query(
          "SELECT quantity::text FROM inventory_balances WHERE ingredient_id=$1 AND location_id=$2 FOR UPDATE",
          [line.ingredient_id, location],
        );
        if (!balance.rowCount || balance.rows[0]!.quantity === null)
          throw new Error("Physically count the destination inventory before receiving.");
        const before = balance.rows[0]!.quantity;
        const changed = await c.query(
          "UPDATE inventory_balances SET quantity=quantity+$1::numeric*$2::numeric,updated_at=now() WHERE ingredient_id=$3 AND location_id=$4 RETURNING quantity::text",
          [entry.quantity, factor, line.ingredient_id, location],
        );
        await c.query(
          `INSERT INTO inventory_transactions(ingredient_id,location_id,actor_id,kind,quantity_delta,quantity_after,quantity_before,reason,operation_id,entered_quantity,entered_unit)
        VALUES($1,$2,$3,'receive',$4::numeric*$5::numeric,$6,$7,$8,$9,$4,$10)`,
          [
            line.ingredient_id,
            location,
            input.actor,
            entry.quantity,
            factor,
            changed.rows[0]!.quantity,
            before,
            "PO receipt " + input.receipt,
            randomUUID(),
            line.order_unit,
          ],
        );
        await c.query(
          `INSERT INTO purchase_receipt_items(receipt_id,order_item_id,ingredient_id,quantity_ordered_unit,quantity_base,order_unit,base_unit,unit_price)
        VALUES($1,$2,$3,$4,$4::numeric*$5::numeric,$6,$7,$8)`,
          [
            input.receipt,
            line.id,
            line.ingredient_id,
            entry.quantity,
            factor,
            line.order_unit,
            line.unit,
            entry.price ?? line.unit_price,
          ],
        );
      }
      const remaining = await c.query(
        "SELECT 1 FROM purchase_order_items WHERE purchase_order_id=$1 AND quantity_received<quantity_ordered LIMIT 1",
        [input.id],
      );
      const next = remaining.rowCount ? "partially_received" : "received";
      await c.query("UPDATE purchase_orders SET status=$1,updated_at=now() WHERE id=$2", [
        next,
        input.id,
      ]);
      await c.query(
        "INSERT INTO purchase_order_events(purchase_order_id,actor_id,action,previous_status,next_status,receipt_id) VALUES($1,$2,'delivery_received',$3,$4,$5)",
        [input.id, input.actor, status, next, input.receipt],
      );
    });
  }

  async function adjustDelivery(input: Adjustment) {
    const reason = input.reason.trim();
    if (!reason || reason.length > 500) throw new Error("Enter a reason of up to 500 characters.");
    await withOrder(input, async (c, status, location) => {
      // Recheck after acquiring the order lock. Another partial delivery need not change status.
      if (input.expectedEventId !== undefined) {
        const latest = await c.query(
          "SELECT coalesce(max(id),0)::text AS revision FROM purchase_order_events WHERE purchase_order_id=$1",
          [input.id],
        );
        if (latest.rows[0]?.revision !== input.expectedEventId)
          throw new Error("The order changed. Review the latest deliveries before correcting it.");
      }
      let next = "closed";
      if (input.receipt === null) {
        if (status !== "partially_received")
          throw new Error("Only partial orders have a remainder to close.");
      } else {
        if (!["received", "partially_received", "closed"].includes(status))
          throw new Error("Cannot reverse a receipt on this order.");
        // Reverse using the recorded base quantities, even if the preferred unit has since changed.
        const items = await c.query(
          `SELECT li.* FROM active_purchase_receipts r
   JOIN purchase_receipt_items li ON li.receipt_id=r.id
   WHERE r.id=$1 AND r.purchase_order_id=$2 ORDER BY li.ingredient_id`,
          [input.receipt, input.id],
        );
        if (!items.rowCount) throw new Error("Receipt missing or already reversed.");
        for (const item of items.rows) {
          const balance = await c.query(
            `UPDATE inventory_balances SET quantity=quantity-$1::numeric,updated_at=now()
     WHERE ingredient_id=$2 AND location_id=$3 AND quantity >= $1::numeric
     RETURNING quantity::text`,
            [item.quantity_base, item.ingredient_id, location],
          );
          if (!balance.rowCount)
            throw new Error("Insufficient counted stock to reverse this receipt.");
          const changed = await c.query(
            `UPDATE purchase_order_items SET quantity_received=quantity_received-$1::numeric
      WHERE id=$2 AND purchase_order_id=$3 RETURNING id`,
            [item.quantity_ordered_unit, item.order_item_id, input.id],
          );
          if (!changed.rowCount) throw new Error("Receipt does not match this order.");
          await c.query(
            `INSERT INTO inventory_transactions(ingredient_id,location_id,actor_id,kind,quantity_delta,quantity_after,quantity_before,reason,operation_id,entered_quantity,entered_unit)
      VALUES($1,$2,$3,'adjust',-$4::numeric,$5::numeric,$5::numeric+$4::numeric,$6,$7,$5::numeric,$8)`,
            [
              item.ingredient_id,
              location,
              input.actor,
              item.quantity_base,
              balance.rows[0]!.quantity,
              "Reverse receipt " + input.receipt + " — " + reason,
              randomUUID(),
              item.base_unit,
            ],
          );
        }
        // Never silently reopen a short-closed order and inflate incoming inventory.
        if (status !== "closed") {
          const remaining = await c.query(
            "SELECT 1 FROM purchase_order_items WHERE purchase_order_id=$1 AND quantity_received>0 LIMIT 1",
            [input.id],
          );
          next = remaining.rowCount ? "partially_received" : "submitted";
        }
      }
      await c.query("UPDATE purchase_orders SET status=$1,updated_at=now() WHERE id=$2", [
        next,
        input.id,
      ]);
      await c.query(
        `INSERT INTO purchase_order_events(purchase_order_id,actor_id,action,previous_status,next_status,reason,receipt_id)
   VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          input.id,
          input.actor,
          input.receipt ? "receipt_reversed" : "remainder_closed",
          status,
          next,
          reason,
          input.receipt,
        ],
      );
    });
  }
  async function purchasingReport() {
    const q = db.sql();
    // Use the same decimal factors for stock receipts and outstanding lines. Keep arithmetic in SQL.
    const [costs, reorders, receipts] = await q.transaction([
      q`SELECT DISTINCT ON (i.id) i.name,i.unit,i.preferred_unit,r.created_at::text,s.name AS supplier,
      (li.quantity_ordered_unit*li.unit_price/li.quantity_base)::text AS cost_per_base
      FROM purchase_receipt_items li JOIN active_purchase_receipts r ON r.id=li.receipt_id
      JOIN purchase_orders p ON p.id=r.purchase_order_id JOIN suppliers s ON s.id=p.supplier_id
      JOIN ingredient_catalog i ON i.id=li.ingredient_id WHERE li.unit_price IS NOT NULL
      ORDER BY i.id,r.created_at DESC,r.id DESC`,
      q`WITH stock AS (
      SELECT ingredient_id AS id,quantity AS on_hand FROM inventory_balances WHERE location_id=${locationId}
    ), incoming AS (
      SELECT ingredient_id,sum((quantity_ordered-quantity_received)*
        ((${JSON.stringify(UNIT_FACTORS)}::jsonb -> order_unit ->> 'factor')::numeric)) AS qty
      FROM purchase_order_items li JOIN purchase_orders p ON p.id=li.purchase_order_id
      WHERE p.destination_location_id=${locationId} AND p.status IN ('submitted','partially_received') GROUP BY ingredient_id
    )
    SELECT i.name,i.unit,i.preferred_unit,stock.on_hand::text,i.par_level::text,i.reorder_point::text,
      COALESCE(incoming.qty,0)::text AS incoming,
      CASE WHEN stock.on_hand IS NOT NULL AND stock.on_hand<=i.reorder_point AND i.par_level IS NOT NULL THEN greatest(i.par_level-stock.on_hand-coalesce(incoming.qty,0),0)::text END AS suggested,
      CASE WHEN s.active THEN s.name END AS supplier
    FROM ingredient_catalog i LEFT JOIN stock ON stock.id=i.id LEFT JOIN incoming ON incoming.ingredient_id=i.id
    LEFT JOIN ingredient_supplier_preferences pref ON pref.ingredient_id=i.id LEFT JOIN suppliers s ON s.id=pref.supplier_id WHERE NOT i.archived ORDER BY i.name`,
      q`SELECT r.id::text,r.purchase_order_id::text,r.reference,r.created_at::text,s.name AS supplier,
      CASE WHEN count(li.unit_price)=count(*) THEN sum(li.quantity_ordered_unit*li.unit_price)::text END AS total
      FROM active_purchase_receipts r JOIN purchase_receipt_items li ON li.receipt_id=r.id JOIN purchase_orders p ON p.id=r.purchase_order_id
      JOIN suppliers s ON s.id=p.supplier_id GROUP BY r.id,r.purchase_order_id,r.reference,r.created_at,s.name ORDER BY r.created_at DESC LIMIT 100`,
    ]);
    return { costs, reorders, receipts };
  }

  return { receiveOrder, adjustDelivery, purchasingReport };
}
