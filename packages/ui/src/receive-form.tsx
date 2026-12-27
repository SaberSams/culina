/** Collects accepted quantities and invoice prices against the remaining order lines. */
"use client";
import { useActionState, useState } from "react";
import type { OrderLine } from "@sabersams/culina-kitchen";
import { Field, Notice, type FormAction } from "./controls.js";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindReceiveForm({
  receiveDelivery,
  stockName,
}: {
  receiveDelivery: FormAction;
  stockName: string;
}) {
  function ReceiveForm({
    id,
    receiptId,
    items,
  }: {
    id: string;
    receiptId: string;
    items: OrderLine[];
  }) {
    const [state, action, pending] = useActionState(receiveDelivery, { ok: false, message: "" });
    const [confirmed, setConfirmed] = useState(false);
    return (
      <section className="admin-card admin-highlight">
        <h2>Receive delivery</h2>
        <p>
          Record accepted quantities only, in the original order units. Enter actual invoice prices
          if different from the order. Count {stockName} stock before receiving. Use a unique
          reference for each delivery. For corrections, reverse the original receipt and use a new
          reference.
        </p>
        <form action={action}>
          <Field type="hidden" name="order_id" value={id} />
          <Field type="hidden" name="receipt_id" value={receiptId} />
          <div className="inventory-form">
            <label>
              Delivery / invoice reference
              <Field name="reference" required maxLength={120} />
            </label>
            <label>
              Discrepancies or damaged goods
              <textarea name="notes" maxLength={1000} />
            </label>
          </div>
          {items
            .filter((x) => Number(x.quantity_received) < Number(x.quantity_ordered))
            .map((x) => (
              <div className="inventory-form" key={x.id}>
                <Field type="hidden" name="line_id" value={x.id} />
                <label>
                  {x.ingredient_name} · Remaining{" "}
                  {Number((Number(x.quantity_ordered) - Number(x.quantity_received)).toFixed(3))}{" "}
                  {x.unit}
                  <Field
                    name="quantity"
                    type="number"
                    min="0"
                    step="0.001"
                    max={(Number(x.quantity_ordered) - Number(x.quantity_received)).toFixed(3)}
                    defaultValue="0"
                  />
                </label>
                <label>
                  Invoice price per {x.unit} (USD)
                  <Field
                    name="price"
                    type="number"
                    min="0"
                    step="0.0001"
                    defaultValue={x.unit_price ?? ""}
                  />
                </label>
              </div>
            ))}
          <label className="admin-confirm admin-check">
            <Field
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I verified the accepted quantities.
          </label>
          <button className="admin-primary" disabled={!confirmed || pending || state.ok}>
            {pending ? "Receiving…" : "Confirm delivery"}
          </button>
          {state.message && <Notice>{state.message}</Notice>}
        </form>
      </section>
    );
  }

  return ReceiveForm;
}
