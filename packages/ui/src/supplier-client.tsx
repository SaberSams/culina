/** Edits supplier contacts, availability, SKUs and preferred ingredient sources. */
"use client";
import { useActionState, useState } from "react";
import { useEditorFocus } from "./editor-focus.js";
import type { Supplier, SupplierCatalogItem } from "@sabersams/culina-kitchen";
import { Field, TableRegion, type FormAction } from "./controls.js";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindSupplierClient({
  saveSupplier,
  setSupplierActive,
  saveSupplierIngredient,
  savePreferredSupplier,
}: {
  saveSupplier: FormAction;
  setSupplierActive: (data: FormData) => Promise<void>;
  saveSupplierIngredient: FormAction;
  savePreferredSupplier: FormAction;
}) {
  const initial = { ok: false, message: "" };
  function SupplierForm({
    supplier,
    onDone,
  }: {
    supplier?: Supplier | undefined;
    onDone?: (() => void) | undefined;
  }) {
    const [state, action, pending] = useActionState(saveSupplier, initial);
    return (
      <form action={action} className="inventory-form">
        {supplier && <Field type="hidden" name="id" value={supplier.id} />}
        <label>
          Supplier name *
          <Field
            name="name"
            required
            maxLength={120}
            defaultValue={supplier?.name ?? ""}
            placeholder="Supplier business name"
          />
        </label>
        <label>
          Contact name
          <Field name="contact_name" maxLength={120} defaultValue={supplier?.contact_name ?? ""} />
        </label>
        <label>
          Email
          <Field name="email" type="email" maxLength={254} defaultValue={supplier?.email ?? ""} />
        </label>
        <label>
          Phone
          <Field name="phone" type="tel" maxLength={40} defaultValue={supplier?.phone ?? ""} />
        </label>
        <label>
          Website (https://)
          <Field
            name="website"
            type="url"
            maxLength={300}
            defaultValue={supplier?.website ?? ""}
            placeholder="https://supplier.example"
          />
        </label>
        <label>
          Delivery schedule / instructions
          <Field
            name="delivery_notes"
            maxLength={500}
            defaultValue={supplier?.delivery_notes ?? ""}
            placeholder="Mon/Wed delivery, order by noon"
          />
        </label>
        <label>
          Internal notes
          <textarea name="notes" maxLength={1000} rows={3} defaultValue={supplier?.notes ?? ""} />
        </label>
        <div>
          <button className="admin-primary" disabled={pending}>
            {pending ? "Saving…" : supplier ? "Update supplier" : "Add supplier"}
          </button>
          {onDone && (
            <button type="button" className="admin-secondary" onClick={onDone}>
              Cancel editing
            </button>
          )}
        </div>
        {state.message && (
          <p role="status" className={state.ok ? "admin-notice-success" : "admin-notice-error"}>
            {state.message}
          </p>
        )}
      </form>
    );
  }
  function SupplierClient({
    suppliers,
    ingredients,
    initialId,
  }: {
    suppliers: Supplier[];
    ingredients: SupplierCatalogItem[];
    initialId?: string;
  }) {
    const [selected, setSelected] = useState<string>("");
    const [query, setQuery] = useState("");
    const [showInactive, setShowInactive] = useState(false);
    const [linkState, linkAction, linkPending] = useActionState(saveSupplierIngredient, initial);
    const [prefState, prefAction, prefPending] = useActionState(savePreferredSupplier, initial);
    const active = suppliers.filter((s) => s.active);
    const rows = suppliers.filter(
      (s) =>
        (showInactive || s.active) &&
        [s.name, s.contact_name, s.email, s.phone].some((v) =>
          v.toLowerCase().includes(query.toLowerCase()),
        ),
    );
    const editing = suppliers.find((s) => s.id === selected);
    const { heading, remember } = useEditorFocus(editing?.id ?? null);
    return (
      <>
        <section className="admin-metrics">
          <div className="admin-card">
            <p>Active suppliers</p>
            <strong>{active.length}</strong>
          </div>
          <div className="admin-card">
            <p>Inactive suppliers</p>
            <strong>{suppliers.length - active.length}</strong>
          </div>
          <div className="admin-card">
            <p>Ingredients with preferences</p>
            <strong>
              {ingredients.filter((i) => i.preferred_supplier_id).length} / {ingredients.length}
            </strong>
          </div>
        </section>
        <section className="admin-card">
          <h2 ref={heading} tabIndex={-1}>
            {editing ? "Edit supplier" : "Add supplier"}
          </h2>
          <p>
            Contact information is internal to the admin console. Supplier names must be unique.
          </p>
          <SupplierForm
            key={editing?.id ?? "new"}
            supplier={editing}
            onDone={editing ? () => setSelected("") : undefined}
          />
        </section>
        <section className="admin-card">
          <h2>Supplier directory</h2>
          <div className="inventory-form">
            <label>
              Search suppliers
              <Field
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Name, contact, phone or email"
              />
            </label>
            <label className="admin-check">
              <Field
                type="checkbox"
                checked={showInactive}
                onChange={(e) => setShowInactive(e.target.checked)}
              />{" "}
              Show inactive suppliers
            </label>
          </div>
          <TableRegion caption="Supplier contacts and status">
            <thead>
              <tr>
                <th scope="col">Supplier</th>
                <th scope="col">Contact</th>
                <th scope="col">Email</th>
                <th scope="col">Phone</th>
                <th scope="col">Delivery</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td>
                    <strong>{s.name}</strong>
                    {s.website && (
                      <div>
                        <a href={s.website} target="_blank" rel="noopener noreferrer">
                          Website
                        </a>
                      </div>
                    )}
                    {s.notes && <small>{s.notes}</small>}
                  </td>
                  <td>{s.contact_name || "—"}</td>
                  <td>{s.email ? <a href={`mailto:${s.email}`}>{s.email}</a> : "—"}</td>
                  <td>{s.phone || "—"}</td>
                  <td>{s.delivery_notes || "—"}</td>
                  <td>{s.active ? "Active" : "Inactive"}</td>
                  <td>
                    <button
                      type="button"
                      className="admin-secondary"
                      aria-label={"Edit " + s.name}
                      onClick={(event) => {
                        remember(event.currentTarget, s.id);
                        setSelected(s.id);
                      }}
                    >
                      Edit
                    </button>
                    <form action={setSupplierActive}>
                      <Field type="hidden" name="id" value={s.id} />
                      <Field type="hidden" name="active" value={String(!s.active)} />
                      <button
                        type="submit"
                        className="admin-secondary"
                        aria-label={(s.active ? "Deactivate " : "Reactivate ") + s.name}
                      >
                        {s.active ? "Deactivate" : "Reactivate"}
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableRegion>
          {rows.length === 0 && <p>No suppliers match your filters.</p>}
        </section>
        <section className="admin-card">
          <h2 id="links">Ingredient suppliers</h2>
          <p>First link an active supplier to an ingredient. Then choose its preferred supplier.</p>
          <form action={linkAction} className="inventory-form">
            <label>
              Ingredient
              <select name="ingredient_id" defaultValue={initialId} required>
                {ingredients.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({i.unit})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Supplier
              <select name="supplier_id" required>
                {active.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Supplier SKU (optional)
              <Field name="supplier_sku" maxLength={100} placeholder="Vendor item number" />
            </label>
            <button
              className="admin-primary"
              disabled={linkPending || !active.length || !ingredients.length}
            >
              Link supplier to ingredient
            </button>
            {linkState.message && <p role="status">{linkState.message}</p>}
          </form>
          <form action={prefAction} className="inventory-form">
            <label>
              Ingredient
              <select name="ingredient_id" defaultValue={initialId} required>
                {ingredients.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Preferred supplier
              <select name="supplier_id">
                <option value="">No preference</option>
                {active.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="admin-primary" disabled={prefPending || !ingredients.length}>
              Save preference
            </button>
            {prefState.message && <p role="status">{prefState.message}</p>}
          </form>
          <TableRegion caption="Preferred suppliers by ingredient">
            <thead>
              <tr>
                <th scope="col">Ingredient</th>
                <th scope="col">Unit</th>
                <th scope="col">Preferred supplier</th>
              </tr>
            </thead>
            <tbody>
              {ingredients.map((i) => (
                <tr key={i.id}>
                  <td>{i.name}</td>
                  <td>{i.unit}</td>
                  <td>{i.preferred_supplier_name ?? "Not selected"}</td>
                </tr>
              ))}
            </tbody>
          </TableRegion>
        </section>
      </>
    );
  }

  return SupplierClient;
}
