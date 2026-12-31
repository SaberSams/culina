"use client";
import { useState } from "react";
import { Field, Dialog, Notice, type Portal } from "./controls.tsx";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindLines({
  createPortal,
  createRecipeIngredient,
}: {
  createPortal: Portal;
  createRecipeIngredient: (
    data: FormData,
  ) => Promise<{ error: string; source?: never } | { source: string; error?: never }>;
}) {
  type Row = { source: string; amount: string };
  function Lines({ options, initial }: { options: string[]; initial: Row[] }) {
    const [rows, set] = useState(initial.length ? initial : [{ source: "", amount: "" }]);

    const [added, setAdded] = useState<string[]>([]);
    const [target, setTarget] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    function open(index: number) {
      setError("");
      setTarget(index);
    }
    async function create(event: React.FormEvent<HTMLFormElement>) {
      event.preventDefault();
      event.stopPropagation();
      if (target === null || busy) return;
      const data = new FormData(event.currentTarget);
      setBusy(true);
      try {
        const result = await createRecipeIngredient(data);
        if ("error" in result && result.error !== undefined) {
          setError(result.error);
          return;
        }
        const source = result.source;
        if (!source) return;
        setAdded((prev) => [...prev, source]);
        set((prev) =>
          target === prev.length
            ? [...prev, { source, amount: "" }]
            : prev.map((row, n) => (n === target ? { ...row, source } : row)),
        );
        setTarget(null);
      } catch {
        setError("Could not confirm the save. Check your connection and try again.");
      } finally {
        setBusy(false);
      }
    }
    return (
      <fieldset>
        <legend>Ingredients and subrecipes</legend>
        {rows.map((line, i) => (
          <div className="line" key={i}>
            <select
              aria-label={"Ingredient " + (i + 1)}
              name="source"
              required
              value={line.source.startsWith("missing:") ? "" : line.source}
              onChange={(e) =>
                e.target.value === "new"
                  ? open(i)
                  : set(rows.map((r, n) => (n === i ? { ...r, source: e.target.value } : r)))
              }
            >
              <option value="">
                {line.source.startsWith("missing:")
                  ? line.source.slice(8) + " (replace or restore)"
                  : "Choose…"}
              </option>
              <option value="new">+ New ingredient…</option>
              {[...new Set([...options, ...added])].map((o) => (
                <option key={o} value={o}>
                  {o.split(":").slice(2).join(":")}
                </option>
              ))}
            </select>
            <Field
              aria-label={"Amount " + (i + 1)}
              name="amount"
              required
              placeholder="120 g"
              value={line.amount}
              onChange={(e) =>
                set(rows.map((r, n) => (n === i ? { ...r, amount: e.target.value } : r)))
              }
            />
            <button
              type="button"
              onClick={() =>
                set(
                  rows.length === 1 ? [{ source: "", amount: "" }] : rows.filter((_, n) => n !== i),
                )
              }
            >
              Remove
            </button>
          </div>
        ))}
        <button type="button" onClick={() => set([...rows, { source: "", amount: "" }])}>
          Add line
        </button>
        <button
          type="button"
          onClick={() => {
            const index = rows.findIndex((r) => !r.source);

            open(index < 0 ? rows.length : index);
          }}
        >
          + New ingredient
        </button>
        {target !== null &&
          createPortal(
            <Dialog
              aria-label="New ingredient"
              ref={(node) => {
                if (node && !node.open) node.showModal();
              }}
              onCancel={(e) => {
                e.preventDefault();
                if (!busy) setTarget(null);
              }}
            >
              <div className="admin-content">
                <form onSubmit={create}>
                  <h2>New ingredient</h2>
                  <p>This saves to Ingredients immediately, even if you discard the recipe.</p>
                  <fieldset disabled={busy}>
                    <label>
                      Name
                      <Field name="name" required />
                    </label>
                    <label>
                      Category
                      <Field name="category" defaultValue="Pantry" required />
                    </label>
                    <label>
                      Preferred unit
                      <select name="preferred_unit">
                        {["g", "kg", "lb", "oz", "mL", "L", "each"].map((unit) => (
                          <option key={unit}>{unit}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Allergens, comma separated
                      <Field name="allergens" />
                    </label>
                    <label>
                      Supplier, brand and label version
                      <Field name="description" />
                    </label>
                    <label>
                      Storage
                      <Field name="storage_guidance" />
                    </label>
                    <label>
                      <Field type="checkbox" name="verified" value="yes" /> I checked this label.
                    </label>
                    {error && <Notice error>{error}</Notice>}
                    <button type="submit">{busy ? "Saving…" : "Save and use"}</button>
                    <button type="button" onClick={() => setTarget(null)}>
                      Cancel
                    </button>
                  </fieldset>
                </form>
              </div>
            </Dialog>,
            document.body,
          )}
      </fieldset>
    );
  }

  return Lines;
}
