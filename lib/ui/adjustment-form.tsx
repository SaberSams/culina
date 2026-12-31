/** Collects the reason and explicit acknowledgment for a receipt reversal or short delivery. */
"use client";
import { useActionState } from "react";
import { Field, Notice, type FormAction } from "./controls.tsx";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindAdjustmentForm({ correctOrder }: { correctOrder: FormAction }) {
  function AdjustmentForm({
    id,
    receipt,
    eventId,
    closed = false,
  }: {
    id: string;
    receipt?: string;
    eventId?: string;
    closed?: boolean;
  }) {
    const [result, action, pending] = useActionState(correctOrder, { ok: false, message: "" });
    const label = receipt ? "Reverse this delivery" : "Close remaining quantity";
    return (
      <details>
        <summary>{label}</summary>
        <form action={action} className="admin-form-grid">
          <Field type="hidden" name="order_id" value={id} />
          {eventId && <Field type="hidden" name="event_id" value={eventId} />}
          <Field type="hidden" name="action" value={receipt ? "reverse" : "close"} />
          {receipt && <Field type="hidden" name="receipt_id" value={receipt} />}
          <p>
            {receipt
              ? "This removes all quantities on this receipt from stock and excludes the receipt from cost reports. " +
                (closed
                  ? "This order stays closed."
                  : "Record the corrected delivery using a new reference.")
              : "Use this when the supplier will not send the balance. Received stock stays unchanged. Future deliveries require a new order."}
          </p>
          <label>
            Reason
            <textarea required name="reason" maxLength={500} />
          </label>
          <label className="admin-check">
            <Field type="checkbox" required name="confirm" value="yes" />I reviewed the stock and
            order changes.
          </label>
          <button className="admin-secondary" disabled={pending || result.ok}>
            {pending ? "Saving…" : label}
          </button>
          {result.message && <Notice error={!result.ok}>{result.message}</Notice>}
        </form>
      </details>
    );
  }

  return AdjustmentForm;
}
