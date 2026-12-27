/** Displays stock, unit preferences, manual movement forms and transaction history. */
"use client";
import { useActionState, useState } from "react";
import type { Balance, Movement } from "@sabersams/culina-kitchen";
import { compatibleUnits, formatQuantity } from "@sabersams/culina-core/units";
import { Field, Notice, DataTable, type FormAction } from "./controls.js";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindInventoryClient({
  saveMovement,
  savePreferredUnit,
  locationLabel,
  stockName,
}: {
  saveMovement: FormAction;
  savePreferredUnit: FormAction;
  locationLabel: (id: string) => string;
  stockName: string;
}) {
  function UnitPreferences({ ingredients }: { ingredients: Balance[] }) {
    const [ingredient, setIngredient] = useState(ingredients[0]?.ingredient_id ?? "");
    const selected = ingredients.find((i) => i.ingredient_id === ingredient);
    const [state, action, pending] = useActionState(savePreferredUnit, { ok: false, message: "" });
    return (
      <section className="admin-card">
        <h2>Preferred ingredient units</h2>
        <p>
          Inventory is always stored as grams, liters, or individual counts. Changing the preferred
          unit only changes how amounts are entered and displayed.
        </p>
        <form action={action} className="inventory-form">
          <label>
            Ingredient
            <select
              name="ingredient"
              value={ingredient}
              onChange={(e) => setIngredient(e.target.value)}
            >
              {ingredients.map((i) => (
                <option key={i.ingredient_id} value={i.ingredient_id}>
                  {i.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Preferred display / entry unit
            <select key={ingredient} name="preferred_unit" defaultValue={selected?.preferred_unit}>
              {selected &&
                compatibleUnits(selected.unit, selected.preferred_unit, selected.package_unit).map(
                  (u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ),
                )}
            </select>
          </label>
          <button className="admin-primary" disabled={pending || !selected}>
            Save unit preference
          </button>
        </form>
        {state.message && <Notice>{state.message}</Notice>}
      </section>
    );
  }
  function InventoryClient({ balances, history }: { balances: Balance[]; history: Movement[] }) {
    const [state, action, pending] = useActionState(saveMovement, { ok: false, message: "" });
    const [search, setSearch] = useState(""),
      [kind, setKind] = useState("count"),
      [ingredient, setIngredient] = useState(balances[0]?.ingredient_id ?? ""),
      [entryUnit, setEntryUnit] = useState(balances[0]?.preferred_unit ?? "");
    const ingredients = balances;
    const selected = balances.find((b) => b.ingredient_id === ingredient);
    const effectiveUnit =
      selected &&
      compatibleUnits(selected.unit, selected.preferred_unit, selected.package_unit).includes(
        entryUnit,
      )
        ? entryUnit
        : (selected?.preferred_unit ?? "");
    const visible = balances.filter((b) => b.name.toLowerCase().includes(search.toLowerCase()));
    const label = locationLabel;
    return (
      <>
        <section className="admin-card">
          <div className="admin-section-heading">
            <div>
              <h2>Record inventory movement</h2>
              <p>
                Use this form for individual {stockName} corrections or receipts. For regular
                service, count what remains at the end of the shift.
              </p>
            </div>
            <span className="admin-badge">Manual stock update</span>
          </div>
          <form action={action} className="inventory-form">
            <label>
              Ingredient
              <select
                name="ingredient"
                value={ingredient}
                onChange={(e) => {
                  setIngredient(e.target.value);
                  setEntryUnit(
                    ingredients.find((i) => i.ingredient_id === e.target.value)?.preferred_unit ??
                      "",
                  );
                }}
              >
                {ingredients.map((i) => (
                  <option key={i.ingredient_id} value={i.ingredient_id}>
                    {i.name} ({i.preferred_unit})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Operation
              <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                {[
                  ["count", "Physical count"],
                  ["receive", "Receive delivery"],
                  ["use", "Use stock"],
                  ["waste", "Record waste"],
                  ["adjust", "Correct balance"],
                ].map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {["count", "adjust"].includes(kind) ? "Actual balance" : "Quantity"}
              <Field
                name="quantity"
                type="number"
                min={["count", "adjust"].includes(kind) ? "0" : "0.001"}
                max="999999999"
                step="0.001"
                required
              />
            </label>
            <label>
              Entry unit
              <select
                name="unit"
                value={effectiveUnit}
                onChange={(e) => setEntryUnit(e.target.value)}
              >
                {selected &&
                  compatibleUnits(
                    selected.unit,
                    selected.preferred_unit,
                    selected.package_unit,
                  ).map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Reason / reference
              <Field
                name="reason"
                required
                maxLength={500}
                placeholder="Delivery reference, count or waste reason"
              />
            </label>
            <p>
              Current balance:{" "}
              {selected?.quantity != null
                ? formatQuantity(selected.quantity, selected.preferred_unit) +
                  " " +
                  selected.preferred_unit
                : "Not counted. Record a physical count first."}
            </p>
            <button className="admin-primary" disabled={pending || !selected}>
              {pending ? "Saving…" : "Save inventory movement"}
            </button>
          </form>
          {state.message && <Notice>{state.message}</Notice>}
        </section>
        <UnitPreferences ingredients={ingredients} />
        <section className="admin-card">
          <h2>{stockName} stock</h2>
          <p>
            {balances.filter((b) => b.quantity === null).length} of {balances.length} balances not
            counted.
          </p>
          <div className="inventory-form">
            <label>
              Search
              <Field
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ingredient name"
              />
            </label>
          </div>
          <div className="admin-table">
            <DataTable>
              <thead>
                <tr>
                  <th>Ingredient</th>

                  <th>On hand</th>
                  <th>Preferred unit</th>
                  <th>Stored as</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((b) => (
                  <tr key={b.ingredient_id + ":" + b.location_id}>
                    <td>{b.name}</td>

                    <td>{formatQuantity(b.quantity, b.preferred_unit)}</td>
                    <td>{b.preferred_unit}</td>
                    <td>{b.unit}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
        </section>
        <section className="admin-card">
          <h2>Transaction history</h2>
          <p>
            Latest 100 movements · timestamps in UTC. Values are displayed in the current preferred
            unit; original entered values are preserved.
          </p>
          <div className="admin-table">
            <DataTable>
              <thead>
                <tr>
                  {[
                    "Date",
                    "Ingredient",
                    "Location",
                    "Operation",
                    "Before",
                    "Entered",
                    "After",
                    "Reason",
                    "GitHub ID",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td>{new Date(h.created_at).toISOString().slice(0, 16).replace("T", " ")}</td>
                    <td>{h.name}</td>
                    <td>{label(h.location_id)}</td>
                    <td>{h.kind}</td>
                    <td>
                      {formatQuantity(h.quantity_before, h.preferred_unit)}{" "}
                      {h.quantity_before !== null ? h.preferred_unit : ""}
                    </td>
                    <td>
                      {h.entered_quantity === null
                        ? "—"
                        : h.entered_quantity + " " + (h.entered_unit ?? "")}
                    </td>
                    <td>
                      {formatQuantity(h.quantity_after, h.preferred_unit)} {h.preferred_unit}
                    </td>
                    <td>{h.reason}</td>
                    <td>{h.actor_id}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
          {!history.length && <p>No movements recorded.</p>}
        </section>
      </>
    );
  }

  return InventoryClient;
}
