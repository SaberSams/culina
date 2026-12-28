/** Searches live kitchen records and creates missing stock independently of the open draft. */
"use client";
import { useState, useRef, useEffect } from "react";
import { formatQuantity } from "@sabersams/culina-core/units";
import type { recipeIngredient } from "./module-views.js";
import type { Card, Line } from "@sabersams/culina-kitchen";
import { unitOptions } from "./unit-options.js";
import { Field, Dialog, Notice, type Portal } from "./controls.js";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindPicker({
  createPortal,
  allowIngredient = true,
  preferredUnits,
  changeIngredient,
}: {
  createPortal: Portal;
  allowIngredient?: boolean;
  preferredUnits?: "metric" | "us-customary" | undefined;
  changeIngredient: (data: FormData) => Promise<{ id: string; error: string }>;
}) {
  function Picker({
    stock,
    cards,
    add,
  }: {
    stock: ReturnType<typeof recipeIngredient>[];
    cards: Card[];
    add: (line: Line) => void;
  }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [visible, show] = useState(false);
    useEffect(() => {
      if (visible) dialog.current?.showModal();
    }, [visible]);
    const [q, search] = useState("");
    const [mode, setMode] = useState("Stock");
    const [error, fail] = useState("");
    const [busy, setBusy] = useState(false);
    const term = q.toLowerCase().trim();
    const matches = stock.filter(
      (i) =>
        !i.archived &&
        [i.id, i.name, i.category, i.packages, i.suppliers].join(" ").toLowerCase().includes(term),
    );
    const recipes = cards.filter(
      (c) => !c.archived && (c.reference + " " + c.body.name).toLowerCase().includes(term),
    );
    function choose(label: string, ingredientId = "", recipeId = "") {
      add({ label, ingredientId, recipeId, amount: "", stage: "" });
      dialog.current?.close();
    }
    async function create(form: FormData) {
      setBusy(true);
      fail("");
      try {
        form.set("intent", "create");
        const result = await changeIngredient(form);
        if (result.error) fail(result.error);
        else choose(String(form.get("name")).trim(), result.id);
      } catch {
        fail("Check the catalog before trying again. The connection was interrupted.");
      } finally {
        setBusy(false);
      }
    }
    return (
      <>
        <button
          className="admin-secondary"
          type="button"
          onClick={() => {
            setMode("Stock");
            search("");
            fail("");
            show(true);
          }}
        >
          + Add ingredient or recipe
        </button>
        {visible &&
          createPortal(
            <div className="admin-root kitchen rc-overlay">
              <Dialog
                ref={dialog}
                onClose={() => show(false)}
                aria-label="Add to recipe"
                onCancel={(e) => {
                  if (busy) e.preventDefault();
                }}
              >
                <div className="rc-bar">
                  <h2>Add to recipe</h2>
                  <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>
                    Close
                  </button>
                </div>
                <div className="rc-bar">
                  {(allowIngredient
                    ? ["Stock", "Recipes", "New ingredient"]
                    : ["Stock", "Recipes"]
                  ).map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={busy}
                      aria-pressed={mode === m}
                      onClick={() => {
                        setMode(m);
                        fail("");
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                {mode === "New ingredient" ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      await create(new FormData(e.currentTarget));
                    }}
                  >
                    <p>This saves a new, uncounted stock item even if you discard the recipe.</p>
                    <fieldset disabled={busy}>
                      <label>
                        Name
                        <Field name="name" required defaultValue={q} maxLength={120} />
                      </label>
                      <label>
                        Category
                        <Field name="category" required list="rc-categories" maxLength={60} />
                      </label>
                      <datalist id="rc-categories">
                        {Array.from(new Set(stock.map((i) => i.category))).map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </datalist>
                      <label>
                        Stock unit
                        <select name="preferred_unit" required defaultValue="">
                          <option value="">Choose unit</option>
                          {unitOptions(preferredUnits).map((u) => (
                            <option key={u}>{u}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Expected allergens (comma separated)
                        <Field name="allergens" maxLength={500} />
                      </label>
                      <label>
                        Storage guidance
                        <Field name="storage_guidance" maxLength={500} />
                      </label>
                      {error && <Notice error>{error}</Notice>}
                      <button className="admin-primary">
                        {busy ? "Saving…" : "Save ingredient and add"}
                      </button>
                    </fieldset>
                  </form>
                ) : (
                  <>
                    <Field
                      aria-label="Search catalog"
                      type="search"
                      placeholder={
                        mode === "Stock"
                          ? "Name, category, supplier or barcode"
                          : "Recipe name or ID"
                      }
                      value={q}
                      onChange={(e) => search(e.target.value)}
                    />
                    <div className="rc-results">
                      {mode === "Stock" ? (
                        matches.length ? (
                          matches.map((i) => (
                            <button key={i.id} type="button" onClick={() => choose(i.name, i.id)}>
                              {i.name}
                              <small>
                                {i.category} ·{" "}
                                {i.quantity === null
                                  ? "Not counted"
                                  : formatQuantity(i.quantity, i.preferred_unit) +
                                    " " +
                                    i.preferred_unit}
                              </small>
                            </button>
                          ))
                        ) : !allowIngredient ? (
                          <p>No matching ingredients.</p>
                        ) : (
                          <button type="button" onClick={() => setMode("New ingredient")}>
                            No stock match. Create “{q}”
                          </button>
                        )
                      ) : recipes.length ? (
                        recipes.map((c) => (
                          <button
                            type="button"
                            key={c.id}
                            onClick={() => choose(c.body.name, "", c.id)}
                          >
                            {c.body.name}
                            <small>
                              {c.reference} · {c.body.yield}
                            </small>
                          </button>
                        ))
                      ) : (
                        <p>No matching recipes</p>
                      )}
                    </div>
                  </>
                )}
              </Dialog>
            </div>,
            document.body,
          )}
      </>
    );
  }

  return Picker;
}
