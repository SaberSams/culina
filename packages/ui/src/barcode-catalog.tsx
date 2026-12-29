/** Maps package codes and net contents to ingredients and manages active barcodes. */
"use client";
import { useActionState, useState } from "react";
import { useEditorFocus } from "./editor-focus.js";
import type { ProductBarcode, CountIngredient } from "@sabersams/culina-kitchen";
import { compatibleUnits } from "@sabersams/culina-core/units";
import { Field, TableRegion, type FormAction } from "./controls.js";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindBarcodeCatalog({
  saveBarcodePackage,
  changeBarcodeStatus,
}: {
  saveBarcodePackage: FormAction;
  changeBarcodeStatus: (data: FormData) => Promise<void>;
}) {
  const initial = { ok: false, message: "" };
  function BarcodeCatalog({
    products,
    ingredients,
    initialId,
  }: {
    products: ProductBarcode[];
    ingredients: CountIngredient[];
    initialId?: string;
  }) {
    const [state, action, pending] = useActionState(saveBarcodePackage, initial);
    const initialItem = ingredients.find((i) => i.id === initialId) ?? ingredients[0];
    const [ingredient, setIngredient] = useState(initialItem?.id ?? "");
    const [barcode, setBarcode] = useState("");
    const [unit, setUnit] = useState(initialItem?.preferred_unit ?? "");
    const [search, setSearch] = useState("");
    const [edit, setEdit] = useState<ProductBarcode | null>(null);
    const { heading, remember } = useEditorFocus(edit?.barcode ?? null);
    const selected = ingredients.find((i) => i.id === ingredient);
    const options = selected
      ? compatibleUnits(selected.unit, selected.preferred_unit, selected.package_unit)
      : [];
    function selectIngredient(id: string) {
      setIngredient(id);
      setUnit(ingredients.find((i) => i.id === id)?.preferred_unit ?? "");
    }
    function editProduct(p: ProductBarcode) {
      setEdit(p);
      setBarcode(p.barcode);
      selectIngredient(p.ingredient_id);
      setUnit(p.package_unit);
    }
    const rows = products.filter((p) =>
      [p.name, p.ingredient_name, p.barcode].some((x) =>
        x.toLowerCase().includes(search.toLowerCase()),
      ),
    );
    return (
      <>
        <section className="admin-card admin-highlight">
          <div className="admin-section-heading">
            <div>
              <h2 ref={heading} tabIndex={-1}>
                {edit ? "Update container" : "Register a container"}
              </h2>
              <p>
                Example: scan the barcode on a 4 lb rice bag. Set quantity to <strong>4</strong> and
                unit to <strong>lb</strong>. Every scan counts one full bag.
              </p>
            </div>
            <span className="admin-badge">Step 1</span>
          </div>
          <form action={action} key={edit?.barcode ?? "new"} className="admin-form-grid">
            <label className="admin-field">
              <span>Barcode *</span>
              <Field
                name="barcode"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                autoComplete="off"
                inputMode="text"
                required
                maxLength={80}
                placeholder="Scan or enter UPC / EAN / vendor label"
              />
            </label>
            <label className="admin-field">
              <span>Ingredient *</span>
              <select
                name="ingredient_id"
                value={ingredient}
                onChange={(e) => selectIngredient(e.target.value)}
                required
              >
                {ingredients.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="admin-field admin-field-wide">
              <span>Container description *</span>
              <Field
                name="name"
                required
                maxLength={120}
                defaultValue={edit?.name ?? ""}
                placeholder="4 lb bag / 1 gallon jug / 14 oz can"
              />
            </label>
            <label className="admin-field">
              <span>Quantity per full container *</span>
              <Field
                name="package_quantity"
                type="number"
                required
                min="0.000001"
                step="0.000001"
                defaultValue={edit?.package_quantity ?? ""}
                placeholder="4"
              />
            </label>
            <label className="admin-field">
              <span>Measurement *</span>
              <select
                name="package_unit"
                value={options.includes(unit) ? unit : (options[0] ?? "")}
                onChange={(e) => setUnit(e.target.value)}
              >
                {options.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
            <div className="admin-field-wide admin-form-actions">
              <button className="admin-primary" disabled={pending || !ingredients.length}>
                {pending ? "Saving…" : edit ? "Save changes" : "Register barcode"}
              </button>
              {edit && (
                <button
                  type="button"
                  className="admin-secondary"
                  onClick={() => {
                    setEdit(null);
                    setBarcode("");
                  }}
                >
                  Clear editor
                </button>
              )}
            </div>
            {state.message && (
              <p role="status" className={state.ok ? "admin-notice-success" : "admin-notice-error"}>
                {state.message}
              </p>
            )}
          </form>
        </section>
        <section className="admin-card">
          <div className="admin-section-heading">
            <div>
              <h2>Registered containers</h2>
              <p>
                Barcodes identify a fixed-size package. Variable-weight items need a label that
                encodes or identifies the exact weight.
              </p>
            </div>
            <span className="admin-badge">{products.filter((p) => p.active).length} active</span>
          </div>
          <label className="admin-field">
            <span>Search barcode, product or ingredient</span>
            <Field
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search registered containers"
            />
          </label>
          <TableRegion caption="Packages by barcode">
            <thead>
              <tr>
                <th scope="col">Barcode</th>
                <th scope="col">Container</th>
                <th scope="col">Ingredient</th>
                <th scope="col">Net quantity</th>
                <th scope="col">Status</th>
                <th scope="col">Manage</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.barcode}>
                  <td>
                    <code>{p.barcode}</code>
                  </td>
                  <td>{p.name}</td>
                  <td>{p.ingredient_name}</td>
                  <td>
                    {p.package_quantity} {p.package_unit}
                  </td>
                  <td>{p.active ? "Active" : "Disabled"}</td>
                  <td>
                    <button
                      type="button"
                      className="admin-secondary"
                      aria-label={"Edit " + p.name + " " + p.barcode}
                      onClick={(event) => {
                        remember(event.currentTarget, p.barcode);
                        editProduct(p);
                      }}
                    >
                      Edit
                    </button>
                    <form action={changeBarcodeStatus} className="admin-inline-form">
                      <Field type="hidden" name="barcode" value={p.barcode} />
                      <Field type="hidden" name="active" value={String(!p.active)} />
                      <button
                        className="admin-secondary"
                        aria-label={(p.active ? "Disable " : "Enable ") + p.name + " " + p.barcode}
                      >
                        {p.active ? "Disable" : "Enable"}
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableRegion>
          {!rows.length && (
            <p className="admin-empty">
              No matching packages. Register a container above to begin scanning.
            </p>
          )}
        </section>
      </>
    );
  }

  return BarcodeCatalog;
}
