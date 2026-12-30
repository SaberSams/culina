/** Provides a searchable active and archived catalog with one ingredient editor at a time. */
"use client";
import { useState, useTransition, type Ref } from "react";
import { useEditorFocus } from "./editor-focus.js";
import type { IngredientRow } from "@sabersams/culina-kitchen";
import { compatibleUnits } from "@sabersams/culina-core/units";
import { unitOptions } from "./unit-options.js";
import { Field, TableRegion } from "./controls.js";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindCatalog({
  changeIngredient,
  barcodeHref,
  stockName,
  preferredUnits,
}: {
  changeIngredient: (data: FormData) => Promise<{ id: string; error: string }>;
  stockName: string;
  barcodeHref?: string;
  preferredUnits?: "metric" | "us-customary" | undefined;
}) {
  type Item = IngredientRow & { recipes: string[] };
  function Catalog({
    rows,
    recipes,
    purchasing,
  }: {
    rows: Item[];
    recipes: boolean;
    purchasing: boolean;
  }) {
    const [query, setQuery] = useState("");
    const [archived, setArchived] = useState(false);
    const [edit, setEdit] = useState<string | null>(null);
    const { heading } = useEditorFocus(edit);
    const [notice, setNotice] = useState("");
    const item = rows.find((i) => i.id === edit);
    const matches = rows.filter(
      (i) =>
        i.archived === archived &&
        [i.name, i.category, i.suppliers, i.packages]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    );
    function open(id: string | null) {
      setNotice("");
      setEdit(id);
    }
    if (edit !== null && (edit === "" || item))
      return (
        <Editor
          key={edit}
          heading={heading}
          recipes={recipes}
          purchasing={purchasing}
          item={item}
          categories={[...new Set(rows.map((r) => r.category))].sort()}
          cancel={() => open(null)}
          saved={(intent) => {
            open(null);
            setQuery("");
            setArchived(intent === "archive");
            setNotice(
              intent === "archive"
                ? "Ingredient archived."
                : intent === "restore"
                  ? "Ingredient restored."
                  : intent === "create"
                    ? "Ingredient created. Count opening stock in Inventory."
                    : "Ingredient saved.",
            );
          }}
        />
      );
    return (
      <section className="admin-card">
        <div className="admin-section-heading">
          <h2 ref={heading} tabIndex={-1}>
            {archived ? "Archived" : "Active"} ingredients · {matches.length}
          </h2>
          <button className="admin-primary" onClick={() => open("")}>
            Add ingredient
          </button>
        </div>
        {notice && (
          <p role="status" className="admin-notice-success">
            {notice}
          </p>
        )}
        <div className="admin-form-grid">
          <label className="admin-field">
            Search
            <Field
              type="search"
              placeholder={
                purchasing
                  ? "Ingredient, category, supplier or barcode"
                  : "Ingredient, category or barcode"
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label className="admin-field">
            Show
            <select
              value={archived ? "archived" : "active"}
              onChange={(e) => {
                setArchived(e.target.value === "archived");
                setNotice("");
              }}
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </label>
        </div>
        {matches.length ? (
          <TableRegion caption="Stock targets and allergen review">
            <thead>
              <tr>
                <th scope="col">Ingredient</th>
                <th scope="col">Category</th>
                <th scope="col">Par</th>
                <th scope="col">Reorder at</th>
                <th scope="col">Allergens</th>
                <th scope="col">Review</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((i) => (
                <tr key={i.id}>
                  <td>
                    <strong>{i.name}</strong>
                  </td>
                  <td>{i.category}</td>
                  <td>{i.par === null ? "—" : i.par + " " + i.preferred_unit}</td>
                  <td>{i.reorder === null ? "—" : i.reorder + " " + i.preferred_unit}</td>
                  <td>
                    {i.allergens.join(", ") || "None listed"} ·{" "}
                    {i.allergens_verified ? "Verified" : "Unverified"}
                  </td>
                  <td>
                    <button
                      className="admin-secondary"
                      aria-label={(archived ? "Review " : "Edit ") + i.name}
                      onClick={() => open(i.id)}
                    >
                      {archived ? "Review" : "Edit"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableRegion>
        ) : (
          <p>No ingredients in this view.</p>
        )}
      </section>
    );
  }

  function Editor({
    heading,
    recipes,
    purchasing,
    item,
    categories,
    cancel,
    saved,
  }: {
    item?: Item | undefined;
    recipes: boolean;
    purchasing: boolean;
    categories: string[];
    heading: Ref<HTMLHeadingElement>;
    cancel: () => void;
    saved: (intent: string) => void;
  }) {
    // Keep the original revision even if navigation refreshes the server props mid-edit.
    const [revision] = useState(item?.revision);
    const [verified, setVerified] = useState(item?.allergens_verified ?? false);
    const [unit, setUnit] = useState(
      item?.preferred_unit ?? (preferredUnits === "us-customary" ? "lb" : "g"),
    );
    const [replace, setReplace] = useState(!item);
    const [error, setError] = useState("");
    const [pending, start] = useTransition();
    const options = item
      ? compatibleUnits(item.unit, item.preferred_unit, item.package_unit)
      : unitOptions(preferredUnits);
    function submit(form: FormData, intent: string) {
      form.set("intent", intent);
      if (item) {
        form.set("id", item.id);
        form.set("revision", String(revision));
      }
      setError("");
      start(async () => {
        let result;
        try {
          result = await changeIngredient(form);
        } catch {
          setError("Connection interrupted. Check the catalog before retrying.");
          return;
        }
        if (result.error) setError(result.error);
        else saved(intent);
      });
    }
    return (
      <>
        <section className="admin-card">
          <div className="admin-section-heading">
            <h2 ref={heading} tabIndex={-1}>
              {item?.name ?? "New ingredient"}
            </h2>
            <button className="admin-secondary" disabled={pending} onClick={cancel}>
              Back to ingredients
            </button>
          </div>
          {item?.archived ? (
            <p>
              Archived · {item.category} · {item.preferred_unit}. Restore to edit this ingredient or
              use it in new transactions.
            </p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit(new FormData(e.currentTarget), item ? "edit" : "create");
              }}
            >
              <fieldset disabled={pending} className="ingredient-fields admin-form-grid">
                <label className="admin-field">
                  Ingredient name
                  <Field required name="name" maxLength={120} defaultValue={item?.name} />
                </label>
                <label className="admin-field">
                  Category
                  <Field
                    required
                    name="category"
                    list="categories"
                    maxLength={60}
                    defaultValue={item?.category}
                    placeholder="Choose or type a category"
                  />
                </label>
                <datalist id="categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
                <label className="admin-field">
                  Description
                  <textarea name="description" maxLength={1000} defaultValue={item?.description} />
                </label>
                <label className="admin-field">
                  Storage instructions
                  <textarea
                    name="storage_guidance"
                    maxLength={500}
                    defaultValue={item?.storage_guidance}
                  />
                </label>
                <label className="admin-field">
                  Expected allergens, separated by commas
                  <Field
                    name="allergens"
                    onChange={() => setVerified(false)}
                    maxLength={500}
                    defaultValue={item?.allergens.join(", ")}
                    placeholder="Soy, wheat"
                  />
                </label>
                <label className="admin-check">
                  <Field
                    name="verified"
                    type="checkbox"
                    value="yes"
                    checked={verified}
                    onChange={(e) => setVerified(e.target.checked)}
                  />
                  I verified the current supplier label
                </label>
                <p className="admin-field-wide">
                  An empty list does not establish that a product is allergen-free. These records
                  are internal.
                </p>
                <label className="admin-field">
                  Preferred unit
                  <select
                    name="preferred_unit"
                    value={unit}
                    onChange={(e) => {
                      setUnit(e.target.value);
                      if (item) setReplace(false);
                    }}
                  >
                    {options.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </label>
                {item ? (
                  <label className="admin-check">
                    <Field
                      type="checkbox"
                      name="replace_targets"
                      value="yes"
                      checked={replace}
                      onChange={(e) => setReplace(e.target.checked)}
                    />
                    Replace stock targets
                  </label>
                ) : (
                  <p>
                    The first unit sets the measurement type. Later changes must stay within that
                    type.
                  </p>
                )}
                {item && (
                  <p className="admin-field-wide">
                    Current par {item.par ?? "unset"} · reorder point {item.reorder ?? "unset"} (
                    {item.preferred_unit}). Changing the preferred unit alone preserves both
                    amounts.
                  </p>
                )}
                {replace && (
                  <>
                    <p className="admin-field-wide">
                      Enter {stockName} targets in {unit}. A blank field clears that target.
                    </p>
                    {(["par", "reorder"] as const).map((key) => (
                      <label className="admin-field" key={key + unit}>
                        {key === "par" ? "Par level" : "Reorder point"} ({unit})
                        <Field
                          name={key}
                          type="number"
                          min="0"
                          max="999999999.999999"
                          step="0.000001"
                          defaultValue={item?.preferred_unit === unit ? (item[key] ?? "") : ""}
                        />
                      </label>
                    ))}
                  </>
                )}
                <div className="admin-form-actions">
                  <button className="admin-primary">
                    {pending ? "Saving…" : item ? "Save changes" : "Create ingredient"}
                  </button>
                </div>
              </fieldset>
            </form>
          )}
          {error && (
            <p role="alert" className="admin-notice-error">
              {error}
            </p>
          )}
        </section>
        {item && (
          <section className="admin-card">
            <h2>Related records</h2>
            {recipes && <p>Recipes · {item.recipes.join(", ") || "No direct references"}</p>}
            {purchasing && <p>Suppliers · {item.suppliers || "None active"}</p>}
            <p>Containers · {item.packages || "None active"}</p>
            {!item.archived && (
              <nav className="admin-top-links" aria-label="Related ingredient records">
                {purchasing && (
                  <a href={"/admin/suppliers?ingredient=" + encodeURIComponent(item.id) + "#links"}>
                    Manage suppliers
                  </a>
                )}
                <a
                  href={
                    barcodeHref ??
                    "/admin/inventory/barcodes?ingredient=" + encodeURIComponent(item.id)
                  }
                >
                  Manage barcodes and package sizes
                </a>
              </nav>
            )}
            <p>
              Archiving hides the ingredient from new transactions. Its recipes, supplier links,
              barcodes and stock history are retained.
            </p>
            <button
              className="admin-secondary"
              disabled={pending}
              onClick={() => {
                if (
                  item.archived ||
                  window.confirm("Archive " + item.name + "? Unsaved changes will be discarded.")
                )
                  submit(new FormData(), item.archived ? "restore" : "archive");
              }}
            >
              {item.archived ? "Restore ingredient" : "Archive ingredient"}
            </button>
          </section>
        )}
      </>
    );
  }

  return Catalog;
}
