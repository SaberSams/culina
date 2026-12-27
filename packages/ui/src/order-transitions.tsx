/** Controls draft submission and cancellation before the first receipt. */
"use client";
import { useActionState } from "react";
import type { OrderStatus } from "@sabersams/culina-kitchen";
import { Field, type FormAction } from "./controls.js";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindOrderTransitions({
  transitionPurchaseOrder,
}: {
  transitionPurchaseOrder: FormAction;
}) {
  function OrderTransitions({
    id,
    status,
    itemsCount,
  }: {
    id: string;
    status: OrderStatus;
    itemsCount: number;
  }) {
    const [state, action, pending] = useActionState(transitionPurchaseOrder, {
      ok: false,
      message: "",
    });
    if (status !== "draft" && status !== "submitted")
      return (
        <section className="admin-card">
          <h2>Order locked</h2>
          <p>Submission and cancellation are unavailable for this order.</p>
        </section>
      );
    return (
      <section className="admin-card">
        <h2>Order actions</h2>
        <p>
          Submitting marks the purchase order as submitted internally. It does <strong>not</strong>{" "}
          notify the supplier or receive inventory. Cancellation preserves the audit history.
        </p>
        <form action={action} className="purchase-order-actions">
          <Field type="hidden" name="id" value={id} />
          {status === "draft" && (
            <button
              type="submit"
              name="target"
              value="submitted"
              disabled={pending || itemsCount === 0}
              className="admin-primary"
            >
              {pending ? "Updating…" : "Mark as submitted"}
            </button>
          )}
          <button
            type="submit"
            name="target"
            value="cancelled"
            disabled={pending}
            className="admin-secondary"
          >
            {pending ? "Updating…" : "Cancel order"}
          </button>
        </form>
        {status === "draft" && itemsCount === 0 && (
          <p>Add at least one ingredient before submitting.</p>
        )}
        {state.message && (
          <p role="alert" className="admin-notice-error">
            {state.message}
          </p>
        )}
      </section>
    );
  }

  return OrderTransitions;
}
