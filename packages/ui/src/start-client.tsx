/** Starts a kitchen shift count or resumes a saved draft. */
"use client";
import { useActionState } from "react";
import type { CountSession } from "@sabersams/culina-kitchen";
import { Field, DataTable, type FormAction } from "./controls.js";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindStartClient({
  startCountSession,
  stockName,
}: {
  startCountSession: FormAction;
  stockName: string;
}) {
  function CountStart({ sessions }: { sessions: CountSession[] }) {
    const [state, action, pending] = useActionState(startCountSession, { ok: false, message: "" });
    const open = sessions.find((s) => s.status === "open" && s.shift_close);
    return (
      <>
        <div className="admin-workflow">
          <div>
            <strong>1</strong>
            <span>Count sealed stock</span>
          </div>
          <div>
            <strong>2</strong>
            <span>Add loose stock</span>
          </div>
          <div>
            <strong>3</strong>
            <span>Review & apply</span>
          </div>
        </div>
        <section className="admin-card admin-highlight">
          <div className="admin-section-heading">
            <div>
              <h2>{stockName} inventory</h2>
              <p>
                Record deliveries first. Count each ingredient, including empty items, then confirm
                the totals. Stock changes only when you finish.
              </p>
            </div>
            <span className="admin-badge">Start here</span>
          </div>
          {open ? (
            <a className="admin-primary" href={"/admin/inventory/count/" + open.id}>
              Resume shift count →
            </a>
          ) : (
            <form action={action} className="admin-form-grid">
              <label className="admin-field">
                <span>Notes (optional)</span>
                <Field
                  name="notes"
                  maxLength={500}
                  placeholder="Lunch service, dinner shift or event name"
                />
              </label>
              <div className="admin-field-wide admin-form-actions">
                <button className="admin-primary" disabled={pending}>
                  {pending ? "Starting…" : "Start shift count →"}
                </button>
              </div>
              {state.message && (
                <p role="alert" className="admin-notice-error">
                  {state.message}
                </p>
              )}
            </form>
          )}
        </section>
        <section className="admin-card">
          <h2>Recent count sessions</h2>
          <div className="admin-table">
            <DataTable>
              <thead>
                <tr>
                  <th>Started</th>
                  <th>Count</th>
                  <th>Finished</th>
                  <th>Status</th>
                  <th>Notes</th>
                  <th>Open</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>{new Date(s.created_at).toLocaleString()}</td>
                    <td>{s.shift_close ? "Shift close" : s.location_name + " · prior count"}</td>
                    <td>{s.completed_at ? new Date(s.completed_at).toLocaleString() : "—"}</td>
                    <td>
                      <span
                        className={
                          "admin-status " +
                          (s.status === "completed"
                            ? "success"
                            : s.status === "open"
                              ? "waiting"
                              : "")
                        }
                      >
                        {s.status}
                      </span>
                    </td>
                    <td>{s.notes || "—"}</td>
                    <td>
                      <a href={"/admin/inventory/count/" + s.id}>View</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
          {sessions.length === 0 && (
            <p className="admin-empty">No counts yet. Start your first session above.</p>
          )}
        </section>
      </>
    );
  }

  return CountStart;
}
