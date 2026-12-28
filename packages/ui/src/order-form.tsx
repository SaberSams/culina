/** Edits supplier orders with ingredient lines, purchasing units and estimated prices. */
"use client";
import { compatibleUnits } from "@sabersams/culina-core/units";
import { useActionState, useState } from "react";
import type { OrderOptions, OrderSummary, OrderLine } from "@sabersams/culina-kitchen";
import { Field, type FormAction } from "./controls.js";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindOrderForm({
  savePurchaseOrder,
  suppliersHref = "/admin/suppliers",
}: {
  savePurchaseOrder: FormAction;
  suppliersHref?: string;
}) {
  type Line = {
    key: number;
    ingredient_id: string;
    quantity_ordered: string;
    order_unit: string;
    unit_price: string;
  };
  function PurchaseOrderForm({
    options,
    order,
    items = [],
  }: {
    options: OrderOptions;
    order?: Pick<OrderSummary, "id" | "status" | "supplier_id" | "expected_at" | "notes">;
    items?: OrderLine[];
  }) {
    const active = options.suppliers.filter((s) => s.active);
    const [supplier, setSupplier] = useState(order?.supplier_id ?? active[0]?.id ?? "");
    const [rows, setRows] = useState<Line[]>(
      items.map((x, i) => ({
        key: i,
        ingredient_id: x.ingredient_id,
        quantity_ordered: x.quantity_ordered,
        order_unit: x.unit,
        unit_price: x.unit_price ?? "",
      })),
    );
    const [nextKey, setNextKey] = useState(items.length);
    const [state, action, pending] = useActionState(savePurchaseOrder, { ok: false, message: "" });
    const available = options.ingredients.filter((i) => i.supplier_id === supplier);
    const availableIds = new Set(available.map((x) => x.ingredient_id));
    function update(key: number, part: Partial<Line>) {
      setRows((prev) => prev.map((x) => (x.key === key ? { ...x, ...part } : x)));
    }
    const totalComplete = rows.every((r) => r.unit_price.trim() !== "");
    const amount = rows.reduce(
      (sum, r) => sum + Number(r.quantity_ordered || 0) * Number(r.unit_price || 0),
      0,
    );
    return (
      <section className="admin-card">
        <h2>{order ? "Edit draft" : "Create draft"}</h2>
        <p>
          Only drafts can be edited. Unit prices are optional; quantities use the inventory
          ingredient's unit. Submitting does not send an email or increase stock.
        </p>
        {active.length === 0 && (
          <p role="alert">
            No active suppliers. <a href={suppliersHref}>Create or activate a supplier first.</a>
          </p>
        )}
        <form action={action}>
          {order && <Field type="hidden" name="id" value={order.id} />}
          <div className="inventory-form">
            <label>
              Supplier
              <select
                name="supplier_id"
                value={supplier}
                onChange={(e) => {
                  setSupplier(e.target.value);
                  setRows([]);
                }}
                required
              >
                {!active.length && <option value="">No active suppliers</option>}
                {active.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Expected delivery date
              <Field type="date" name="expected_at" defaultValue={order?.expected_at ?? ""} />
            </label>
            <label>
              Notes
              <Field
                name="notes"
                maxLength={2000}
                defaultValue={order?.notes ?? ""}
                placeholder="PO reference, special instructions"
              />
            </label>
          </div>
          <h3>Line items</h3>
          <p>
            Link ingredients to this supplier on the <a href={suppliersHref}>Suppliers page</a>{" "}
            before adding them here.
          </p>
          {rows.map((r, index) => (
            <div className="purchase-order-line" key={r.key}>
              <label>
                Ingredient
                <select
                  required
                  name="ingredient_id"
                  value={availableIds.has(r.ingredient_id) ? r.ingredient_id : ""}
                  onChange={(e) =>
                    update(r.key, {
                      ingredient_id: e.target.value,
                      order_unit:
                        available.find((i) => i.ingredient_id === e.target.value)?.preferred_unit ??
                        "",
                    })
                  }
                >
                  <option value="">Select ingredient</option>
                  {available.map((i) => (
                    <option key={i.ingredient_id} value={i.ingredient_id}>
                      {i.name} ({i.preferred_unit}
                      {i.supplier_sku ? ", SKU " + i.supplier_sku : ""})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Order unit
                <select
                  name="order_unit"
                  required
                  value={r.order_unit}
                  onChange={(e) =>
                    update(r.key, {
                      order_unit: e.target.value,
                      quantity_ordered: "",
                      unit_price: "",
                    })
                  }
                >
                  <option value="">Select unit</option>
                  {available
                    .filter((i) => i.ingredient_id === r.ingredient_id)
                    .flatMap((i) =>
                      compatibleUnits(i.unit, i.preferred_unit, i.package_unit).map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      )),
                    )}
                </select>
              </label>
              <label>
                Quantity
                <Field
                  required
                  type="number"
                  name="quantity_ordered"
                  min="0.001"
                  step="0.001"
                  max="999999999.999"
                  value={r.quantity_ordered}
                  onChange={(e) => update(r.key, { quantity_ordered: e.target.value })}
                />
              </label>
              <label>
                Unit price (USD)
                <Field
                  type="number"
                  name="unit_price"
                  min="0"
                  step="0.0001"
                  max="999999999.9999"
                  value={r.unit_price}
                  onChange={(e) => update(r.key, { unit_price: e.target.value })}
                  placeholder="Optional"
                />
              </label>
              <button
                className="admin-secondary"
                type="button"
                onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}
                aria-label={"Remove line " + (index + 1)}
              >
                Remove
              </button>
            </div>
          ))}
          <div className="admin-top">
            <button
              type="button"
              className="admin-secondary"
              disabled={!available.length || rows.length >= 40}
              onClick={() => {
                setRows((x) => [
                  ...x,
                  {
                    key: nextKey,
                    ingredient_id: "",
                    quantity_ordered: "",
                    order_unit: "",
                    unit_price: "",
                  },
                ]);
                setNextKey((n) => n + 1);
              }}
            >
              Add ingredient
            </button>
            <strong>
              {rows.length
                ? totalComplete
                  ? "Estimated total: $" + amount.toFixed(2)
                  : "Estimated total: incomplete prices"
                : "No lines added"}
            </strong>
          </div>
          {rows.length >= 40 && <p>Maximum 40 ingredients per order.</p>}
          <div className="purchase-order-actions">
            <button className="admin-primary" disabled={pending || !active.length}>
              {pending ? "Saving…" : "Save draft"}
            </button>
          </div>
          {state.message && (
            <p role="status" className="admin-notice-error">
              {state.message}
            </p>
          )}
        </form>
      </section>
    );
  }

  return PurchaseOrderForm;
}
