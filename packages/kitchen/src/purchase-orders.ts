import { withTransaction, requireActiveOwner } from "./transaction.js";
import { assertCompatible } from "@sabersams/culina-core/units";
import { validateOrder } from "./purchase-order-validation.mjs";
import { randomUUID } from "node:crypto";
import type { KitchenSettings } from "./driver.js";
/** Loads supplier order data and enforces draft, submission and cancellation rules. */

export type OrderStatus =
  "draft" | "submitted" | "partially_received" | "received" | "closed" | "cancelled";
export type OrderSummary = {
  id: string;
  supplier_id: string;
  supplier_name: string;
  destination_location_id: string;
  location_name: string;
  status: OrderStatus;
  expected_at: string | null;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  notes: string;
  created_by: string;
  line_count: number;
  estimated_total: string | null;
};
export type OrderLine = {
  id: string;
  ingredient_id: string;
  ingredient_name: string;
  unit: string;
  quantity_ordered: string;
  quantity_received: string;
  unit_price: string | null;
  currency_code: string;
};
export type OrderEvent = {
  id: string;
  action: string;
  reason: string | null;
  receipt_id: string | null;
  previous_status: string | null;
  next_status: string;
  actor_id: string;
  created_at: string;
};
export type OrderSupplier = { id: string; name: string; active: boolean };
export type OrderIngredient = {
  supplier_id: string;
  ingredient_id: string;
  name: string;
  unit: string;
  preferred_unit: string;
  package_unit: string | null;
  supplier_sku: string;
};

export type OrderOptions = {
  suppliers: OrderSupplier[];
  ingredients: OrderIngredient[];
};
export type OrderDetail = {
  order: OrderSummary;
  items: OrderLine[];
  events: OrderEvent[];
  receipts: { id: string; reference: string; notes: string; reversed: boolean; contents: string }[];
};
export type OrderDraft = {
  supplier_id: string;
  destination_location_id: string;
  expected_at: string | null;
  notes: string;
  items: {
    ingredient_id: string;
    quantity_ordered: string;
    unit_price: string | null;
    order_unit: string;
  }[];
};

export function createPurchaseOrders({ db, locationId }: KitchenSettings) {
  async function purchaseOrderOptions(): Promise<OrderOptions> {
    const sql = db.sql();
    const [suppliers, ingredients] = await sql.transaction([
      sql`SELECT id::text,name,active FROM suppliers ORDER BY active DESC,lower(name)`,
      sql`SELECT si.supplier_id::text,si.ingredient_id,i.name,i.unit,i.preferred_unit,i.package_unit,si.supplier_sku
     FROM supplier_ingredients si JOIN ingredient_catalog i ON i.id=si.ingredient_id WHERE NOT i.archived ORDER BY i.name`,
    ]);
    return {
      suppliers: suppliers as OrderSupplier[],
      ingredients: ingredients as OrderIngredient[],
    };
  }
  const orderSelect = `SELECT p.id::text,p.supplier_id::text,s.name AS supplier_name,p.destination_location_id,
 l.name AS location_name,p.status,to_char(p.expected_at,'YYYY-MM-DD') AS expected_at,
 p.created_at::text,p.updated_at::text,p.submitted_at::text,p.notes,p.created_by,
 COUNT(li.id)::integer AS line_count,
 CASE WHEN COUNT(li.id)=COUNT(li.unit_price) THEN COALESCE(SUM(li.quantity_ordered*li.unit_price),0)::text ELSE NULL END AS estimated_total
 FROM purchase_orders p JOIN suppliers s ON s.id=p.supplier_id
 JOIN locations l ON l.id=p.destination_location_id LEFT JOIN purchase_order_items li ON li.purchase_order_id=p.id`;
  const groupBy = ` GROUP BY p.id,s.name,l.name`;
  async function purchaseOrderList(): Promise<OrderSummary[]> {
    const sql = db.sql();
    return (await sql.query(
      orderSelect + groupBy + " ORDER BY p.created_at DESC LIMIT 200",
      [],
    )) as OrderSummary[];
  }
  async function purchaseOrderDetail(id: string): Promise<OrderDetail | null> {
    const sql = db.sql();
    // Read the revision first so a concurrent delivery cannot leave stale lines with a newer token.
    const events =
      await sql`SELECT id::text,action,reason,receipt_id::text,previous_status,next_status,actor_id,created_at::text
    FROM purchase_order_events WHERE purchase_order_id=${id}::uuid ORDER BY purchase_order_events.id DESC`;
    const [orders, items, receipts] = await sql.transaction([
      sql.query(orderSelect + " WHERE p.id=$1::uuid" + groupBy, [id]),
      sql`SELECT li.id::text,li.ingredient_id,i.name AS ingredient_name,li.order_unit AS unit,
    li.quantity_ordered::text,li.quantity_received::text,li.unit_price::text,li.currency_code
    FROM purchase_order_items li JOIN ingredient_catalog i ON i.id=li.ingredient_id
    WHERE li.purchase_order_id=${id}::uuid ORDER BY i.name`,
      sql`SELECT r.id::text,r.reference,r.notes,a.id IS NULL AS reversed,
 string_agg(i.name || ' × ' || li.quantity_ordered_unit::text || ' ' || li.order_unit || coalesce(' @ $' || li.unit_price::text,''), ', ' ORDER BY i.name) AS contents
 FROM purchase_receipts r LEFT JOIN active_purchase_receipts a ON a.id=r.id
 JOIN purchase_receipt_items li ON li.receipt_id=r.id JOIN ingredient_catalog i ON i.id=li.ingredient_id
 WHERE r.purchase_order_id=${id}::uuid GROUP BY r.id,a.id ORDER BY r.created_at DESC`,
    ]);
    if (!orders.length) return null;
    return {
      order: orders[0] as OrderSummary,
      items: items as OrderLine[],
      events: events as OrderEvent[],
      receipts: receipts as OrderDetail["receipts"],
    };
  }
  async function writePurchaseOrder(input: {
    id?: string;
    draft: OrderDraft;
    actor: string;
  }): Promise<string> {
    const draft: OrderDraft = validateOrder(input.draft, locationId);
    return withTransaction(db, async (client) => {
      await requireActiveOwner(
        client,
        input.actor,
        () => new Error("Owner is not active in database."),
      );
      const supplier = await client.query("SELECT id FROM suppliers WHERE id=$1::uuid AND active", [
        draft.supplier_id,
      ]);
      const location = await client.query(
        "SELECT id FROM locations WHERE id=$1 AND active AND id=$2",
        [draft.destination_location_id, locationId],
      );
      if (supplier.rowCount !== 1 || location.rowCount !== 1)
        throw new Error("Check the supplier and stock location status.");
      const id = input.id ?? randomUUID();
      if (input.id) {
        const lock = await client.query(
          "SELECT status FROM purchase_orders WHERE id=$1::uuid AND destination_location_id=$2 FOR UPDATE",
          [id, locationId],
        );
        if (lock.rowCount !== 1 || lock.rows[0]!.status !== "draft")
          throw new Error("Only draft purchase orders may be edited.");
        await client.query(
          "UPDATE purchase_orders SET supplier_id=$1::uuid,destination_location_id=$2,expected_at=$3::date,notes=$4,updated_at=now() WHERE id=$5::uuid",
          [draft.supplier_id, draft.destination_location_id, draft.expected_at, draft.notes, id],
        );
        await client.query("DELETE FROM purchase_order_items WHERE purchase_order_id=$1::uuid", [
          id,
        ]);
      } else {
        await client.query(
          "INSERT INTO purchase_orders(id,supplier_id,destination_location_id,expected_at,notes,created_by) VALUES ($1::uuid,$2::uuid,$3,$4::date,$5,$6)",
          [
            id,
            draft.supplier_id,
            draft.destination_location_id,
            draft.expected_at,
            draft.notes,
            input.actor,
          ],
        );
      }
      for (const line of draft.items) {
        const itemUnit = await client.query(
          "SELECT unit,preferred_unit,package_unit FROM ingredient_catalog WHERE id=$1 AND NOT archived FOR SHARE",
          [line.ingredient_id],
        );
        if (itemUnit.rowCount !== 1) throw new Error("Ingredient not found.");
        assertCompatible(
          line.order_unit,
          String(itemUnit.rows[0]!.unit),
          String(itemUnit.rows[0]!.preferred_unit),
          itemUnit.rows[0]!.package_unit ? String(itemUnit.rows[0]!.package_unit) : null,
        );
        const created = await client.query(
          `INSERT INTO purchase_order_items(id,purchase_order_id,ingredient_id,quantity_ordered,unit_price,order_unit)
     SELECT $1::uuid,$2::uuid,si.ingredient_id,$3::numeric,$4::numeric,$7
     FROM supplier_ingredients si WHERE si.supplier_id=$5::uuid AND si.ingredient_id=$6 RETURNING id`,
          [
            randomUUID(),
            id,
            line.quantity_ordered,
            line.unit_price,
            draft.supplier_id,
            line.ingredient_id,
            line.order_unit,
          ],
        );
        if (created.rowCount !== 1)
          throw new Error("Every line item must be linked to the selected supplier.");
      }
      await client.query(
        "INSERT INTO purchase_order_events(purchase_order_id,actor_id,action,previous_status,next_status) VALUES ($1::uuid,$2,$3,$4,$5)",
        [
          id,
          input.actor,
          input.id ? "draft_updated" : "created",
          input.id ? "draft" : null,
          "draft",
        ],
      );
      return id;
    });
  }
  async function changePurchaseOrderStatus(
    id: string,
    target: "submitted" | "cancelled",
    actor: string,
  ): Promise<void> {
    return withTransaction(db, async (client) => {
      await requireActiveOwner(client, actor, () => new Error("Owner is not active in database."));
      const current = await client.query(
        "SELECT p.status,p.supplier_id,s.active FROM purchase_orders p JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=$1::uuid AND p.destination_location_id=$2 FOR UPDATE OF p",
        [id, locationId],
      );
      if (current.rowCount !== 1) throw new Error("Purchase order not found.");
      const status = current.rows[0]!.status;
      if (target === "submitted") {
        if (status !== "draft") throw new Error("Only a draft can be submitted.");
        if (!current.rows[0]!.active) throw new Error("Supplier is inactive.");
        const count = await client.query(
          "SELECT count(*)::integer AS total FROM purchase_order_items WHERE purchase_order_id=$1::uuid",
          [id],
        );
        if (count.rows[0]!.total === 0)
          throw new Error("Add at least one line item before submitting.");
      } else if (status !== "draft" && status !== "submitted")
        throw new Error("Only draft or submitted orders can be cancelled.");
      await client.query(
        "UPDATE purchase_orders SET status=$1,submitted_at=CASE WHEN $1='submitted' THEN now() ELSE submitted_at END,updated_at=now() WHERE id=$2::uuid",
        [target, id],
      );
      await client.query(
        "INSERT INTO purchase_order_events(purchase_order_id,actor_id,action,previous_status,next_status) VALUES ($1::uuid,$2,$3,$4,$5)",
        [id, actor, target, status, target],
      );
    });
  }

  return {
    validateOrder: (raw: unknown): OrderDraft => validateOrder(raw, locationId),
    purchaseOrderOptions,
    purchaseOrderList,
    purchaseOrderDetail,
    writePurchaseOrder,
    changePurchaseOrderStatus,
  };
}
