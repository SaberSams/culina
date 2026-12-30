/** Edits the kitchen card in place while keeping unsaved changes across catalog refreshes. */
"use client";
import { useEffect, useState } from "react";
import type { Card, Body, Change } from "@sabersams/culina-kitchen";
import type { recipeIngredient } from "./module-views.js";
import { formatQuantity } from "@sabersams/culina-core/units";
import { allergensFor } from "@sabersams/culina-kitchen/cards";
import Reader from "./reader.js";
import { bindPicker } from "./picker.js";
import { Field, type Portal } from "./controls.js";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindEditor({
  categories,
  defaultCategory,
  allowIngredient = true,
  preferredUnits,
  cardSize,
  photoPath = "/admin/recipes/photo",
  changeRecipe,
  changeIngredient,
  createPortal,
}: {
  categories: readonly string[];
  defaultCategory: string;
  allowIngredient?: boolean;
  preferredUnits?: "metric" | "us-customary" | undefined;
  cardSize?: "3x5" | "4x6" | undefined;
  photoPath?: string;
  changeRecipe: (data: Change) => Promise<{ card: Card | null; error: string }>;
  changeIngredient: (data: FormData) => Promise<{ id: string; error: string }>;
  createPortal: Portal;
}) {
  const Picker = bindPicker({ changeIngredient, createPortal, allowIngredient, preferredUnits });

  const blank: Card = {
    reference: "",
    id: "",
    revision: 0,
    archived: false,
    has_photo: false,
    body: {
      name: "",
      category: defaultCategory,
      yield: "",
      portion: "",
      equipment: "",
      lines: [],
      steps: [""],
      method: "",
      storage: "",
      prep: "",
      cook: "",
      notes: "",
      allergenNote: "",
    },
  };
  function move<T>(items: T[], index: number, delta: number) {
    const copy = items.slice();
    const [item] = copy.splice(index, 1);
    if (delta && item !== undefined) copy.splice(index + delta, 0, item);
    return copy;
  }
  // Resize locally so the server receives only a bounded JPEG, without camera metadata.
  async function resize(file: File) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    for (const quality of [0.84, 0.65, 0.45]) {
      const data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
      if (data && data.length <= 533332) return data;
    }
    throw new Error("Large photo");
  }
  function Editor({
    cards,
    stock,
    selectedId,
  }: {
    cards: Card[];
    stock: ReturnType<typeof recipeIngredient>[];
    selectedId?: string | undefined;
  }) {
    const initial =
      cards.find((c) => c.id === selectedId) ?? cards.find((c) => !c.archived) ?? blank;
    const [card, setCard] = useState(initial);
    const [browse, setBrowse] = useState(false);
    const [editing, setEditing] = useState(!card.id);
    const [original, setOriginal] = useState(card);
    const [photo, setPhoto] = useState<string | null | undefined>();
    const [query, search] = useState("");
    const [archived, showArchived] = useState(initial.archived);
    const [dirty, setDirty] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, report] = useState("");
    const b = card.body;
    const summary = allergensFor(b, cards, stock);
    const list = cards.filter(
      (c) =>
        c.archived === archived &&
        [c.reference, c.id, c.body.name, c.body.category, ...c.body.lines.map((l) => l.label)]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    );
    const src = photo
      ? "data:image/jpeg;base64," + photo
      : photo === undefined && card.has_photo
        ? photoPath + "?id=" + encodeURIComponent(card.id) + "&v=" + card.revision
        : "";
    useEffect(() => {
      if (!dirty) return;
      function warn(e: BeforeUnloadEvent) {
        e.preventDefault();
        e.returnValue = true;
      }
      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
    }, [dirty]);
    function open(next: Card, copy = false) {
      if (dirty && !copy && !confirm("Discard your unsaved recipe changes?")) return;
      setBrowse(false);
      setCard(next);
      setOriginal(next);
      setEditing(!next.id);
      setPhoto(undefined);
      setDirty(copy);
      report("");
      showArchived(next.archived);
      search("");
    }
    async function duplicate() {
      setBusy(true);
      try {
        // Copy the image only when the owner asks for a duplicate.
        let copy: string | undefined;
        if (src) {
          const response = await fetch(src);
          if (!response.ok) throw new Error();
          const bytes = new Uint8Array(await response.arrayBuffer());
          let binary = "";
          for (const byte of bytes) binary += String.fromCharCode(byte);
          copy = btoa(binary);
        }
        open({ ...blank, body: { ...b, name: b.name.slice(0, 113) + " (copy)" } }, true);
        setPhoto(copy);
      } catch {
        report("Could not copy the recipe photo. Please retry.");
      } finally {
        setBusy(false);
      }
    }
    function patch(fields: Partial<Body>) {
      setCard((prev) => ({ ...prev, body: { ...prev.body, ...fields } }));
      setDirty(true);
      report("");
    }
    async function save(intent: Change["intent"]) {
      if (busy) return;
      if (intent === "archive" && !confirm("Archive this recipe?")) return;
      setBusy(true);
      report("");
      try {
        const result = await changeRecipe({
          id: card.id,
          revision: card.revision,
          intent,
          body: b,
          ...(photo === undefined ? {} : { photo }),
        });
        if (!result.card || result.error) {
          report(result.error);
          return;
        }
        setCard(result.card);
        setOriginal(result.card);
        setEditing(false);
        setPhoto(undefined);
        setDirty(false);
        showArchived(result.card.archived);
        search("");
        report(
          intent === "archive"
            ? "Recipe archived."
            : intent === "restore"
              ? "Recipe restored."
              : "Saved " + result.card.body.name + ".",
        );
      } catch {
        report("Connection interrupted. Check the catalog before retrying.");
      } finally {
        setBusy(false);
      }
    }
    function field(
      key: Exclude<keyof Body, "lines" | "steps">,
      label: string,
      max: number,
      required = false,
    ) {
      const props = {
        value: b[key],
        maxLength: max,
        required,
        onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
          patch({ [key]: e.target.value }),
      };
      return (
        <label>
          {label}
          {max > 500 || key === "yield" || key === "portion" ? (
            <textarea {...props} rows={key === "method" ? 5 : 1} />
          ) : (
            <Field
              {...props}
              type={key === "prep" || key === "cook" ? "number" : "text"}
              min={0}
              max={99999}
            />
          )}
        </label>
      );
    }
    function controls(key: "lines" | "steps", i: number) {
      const name = (key === "lines" ? "ingredient " : "step ") + (i + 1);
      function change(delta: number) {
        if (key === "lines") patch({ lines: move(b.lines, i, delta) });
        else patch({ steps: move(b.steps, i, delta) });
      }
      return (
        <div className="rc-tools">
          {[-1, 1, 0].map((d) => (
            <button
              type="button"
              key={d}
              disabled={d !== 0 && (i + d < 0 || i + d >= b[key].length)}
              aria-label={d ? "Move " + name + (d < 0 ? " up" : " down") : "Remove " + name}
              onClick={() => change(d)}
            >
              {d === 0 ? "×" : d < 0 ? "↑" : "↓"}
            </button>
          ))}
        </div>
      );
    }
    return (
      <div className="rc-layout">
        <aside className="admin-card" aria-label="Recipe library">
          <button className="rc-mobile" aria-expanded={browse} onClick={() => setBrowse(!browse)}>
            {browse ? "Close list" : "Find or create a recipe"} · {list.length}
          </button>
          <div className={browse ? "" : "rc-collapsed"}>
            <div className="rc-bar">
              <button className="admin-primary" disabled={busy} onClick={() => open(blank)}>
                + New recipe
              </button>
              <button disabled={busy} onClick={() => showArchived(!archived)}>
                {archived ? "View active" : "View archived"}
              </button>
            </div>
            <Field
              aria-label="Find recipes"
              type="search"
              placeholder="Recipe or ingredient"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <small>
              {list.length} {archived ? "archived" : "active"} recipes
            </small>
            <div className="rc-results">
              {list.map((c) => (
                <button
                  disabled={busy}
                  key={c.id}
                  aria-current={card.id === c.id}
                  onClick={() => open(c)}
                >
                  {c.body.name}
                  <small>
                    {c.reference} · {c.body.category.replaceAll("-", " ")}
                  </small>
                </button>
              ))}
            </div>
          </div>
        </aside>
        <div className="rc-work">
          <div className="rc-bar rc-actions">
            <strong>
              {card.archived
                ? "Archived"
                : dirty
                  ? "Unsaved changes"
                  : card.id
                    ? "Revision " + card.revision
                    : "New recipe"}
            </strong>
            {card.id && (
              <button disabled={busy || dirty} onClick={duplicate}>
                Duplicate
              </button>
            )}
            {card.id && (
              <button
                disabled={busy || dirty}
                onClick={() => save(card.archived ? "restore" : "archive")}
              >
                {card.archived ? "Restore" : "Archive"}
              </button>
            )}
            {!card.archived && !editing && (
              <button
                disabled={busy}
                className="admin-secondary"
                onClick={() => {
                  setEditing(true);
                  report("");
                }}
              >
                Edit
              </button>
            )}
            {editing && card.id && (
              <button disabled={busy} onClick={() => open(original)}>
                Cancel
              </button>
            )}
            {editing && !card.archived && (
              <button disabled={busy} className="admin-primary" form="rc-edit">
                {busy ? "Working…" : "Save recipe"}
              </button>
            )}
            {message && <div role="status">{message}</div>}
          </div>
          {!editing ? (
            <Reader
              key={card.id}
              card={card}
              cardSize={cardSize}
              cards={cards}
              src={src}
              summary={summary}
              edit={(body) => {
                setEditing(true);
                patch(body);
                report("Review scaled amounts, yield and directions before saving.");
              }}
            />
          ) : (
            <form
              id="rc-edit"
              onSubmit={(e) => {
                e.preventDefault();
                save(card.id ? "edit" : "create");
              }}
            >
              <fieldset disabled={busy || card.archived} className="rc-paper">
                <div className="rc-heading">
                  <Field
                    aria-label="Recipe name"
                    required
                    maxLength={120}
                    placeholder="Recipe name"
                    value={b.name}
                    onChange={(e) => patch({ name: e.target.value })}
                  />
                  <strong>
                    {card.reference && b.category === original.body.category
                      ? card.reference
                      : b.category.charAt(0).toUpperCase() + "-??"}
                  </strong>
                </div>
                <div className="rc-meta">
                  {field("yield", "Yield", 300, true)}
                  {field("portion", "Portion", 300)}
                  {field("equipment", "Equipment", 1000)}
                </div>
                <div className="rc-columns">
                  <section>
                    <h2>Ingredients</h2>
                    {b.lines.map((line, i) => {
                      const item = stock.find((x) => x.id === line.ingredientId);
                      const sub = cards.find((c) => c.id === line.recipeId);
                      const update = (part: Partial<typeof line>) =>
                        patch({ lines: b.lines.map((v, j) => (i === j ? { ...v, ...part } : v)) });
                      return (
                        <div key={i} className="rc-line">
                          <div>
                            <textarea
                              rows={1}
                              required
                              aria-label={"Amount and unit " + (i + 1)}
                              maxLength={120}
                              placeholder="½ cup"
                              value={line.amount}
                              onChange={(e) => update({ amount: e.target.value })}
                            />
                            <textarea
                              rows={1}
                              required
                              aria-label={"Ingredient label " + (i + 1)}
                              maxLength={160}
                              value={line.label}
                              onChange={(e) => update({ label: e.target.value })}
                            />
                          </div>
                          <div>
                            <small>
                              {item
                                ? (item.name === line.label ? "" : item.name + " · ") +
                                  (item.archived
                                    ? "Archived"
                                    : item.quantity == null
                                      ? "Not counted"
                                      : formatQuantity(item.quantity, item.preferred_unit) +
                                        " " +
                                        item.preferred_unit +
                                        " in stock")
                                : sub
                                  ? "Recipe · " + sub.reference + " " + sub.body.name
                                  : line.ingredientId || line.recipeId
                                    ? "Missing link"
                                    : "Intermediate"}
                              {line.stage && " · " + line.stage}
                            </small>
                            {controls("lines", i)}
                          </div>
                        </div>
                      );
                    })}
                    {!b.lines.length && (
                      <p>Add at least one ingredient, then enter its amount and unit.</p>
                    )}
                    {!card.archived && (
                      <div className="rc-add">
                        <Picker
                          key={card.id}
                          stock={stock}
                          cards={cards.filter((c) => c.id !== card.id)}
                          add={(line) => patch({ lines: [...b.lines, line] })}
                        />
                      </div>
                    )}
                  </section>
                  <section>
                    <h2>Directions</h2>
                    <ol>
                      {b.steps.map((step, i) => (
                        <li key={i}>
                          <textarea
                            required
                            rows={2}
                            aria-label={"Step " + (i + 1)}
                            placeholder="Describe this step"
                            maxLength={1000}
                            value={step}
                            onChange={(e) =>
                              patch({
                                steps: b.steps.map((s, j) => (j === i ? e.target.value : s)),
                              })
                            }
                          />
                          {controls("steps", i)}
                        </li>
                      ))}
                    </ol>
                    <button
                      className="admin-secondary"
                      type="button"
                      onClick={() => patch({ steps: [...b.steps, ""] })}
                    >
                      + Add step
                    </button>
                  </section>
                </div>
                <div className="rc-strip">{field("storage", "Storage & food safety", 2000)}</div>
                {field("notes", "Notes", 2000)}
              </fieldset>

              <fieldset disabled={busy || card.archived} className="admin-card rc-details">
                <h2>Kitchen details</h2>
                <div className="rc-bar">
                  <label>
                    Category
                    <select
                      value={b.category}
                      onChange={(e) => patch({ category: e.target.value })}
                    >
                      {categories.map((x) => (
                        <option key={x} value={x}>
                          {x.replaceAll("-", " ")} ({x.charAt(0).toUpperCase()})
                        </option>
                      ))}
                    </select>
                  </label>
                  {field("prep", "Prep (min)", 5)}
                  {field("cook", "Cook (min)", 5)}
                </div>
                {field("method", "Full instructions (separate from card steps)", 20000)}
                <strong>Expected allergens · {summary.names.join(", ") || "None recorded"}</strong>
                <p>
                  {summary.pending.length
                    ? "Needs review — " + summary.pending.join(", ") + ". "
                    : ""}
                  Verify supplier labels and cross-contact before service.
                </p>
                {field("allergenNote", "Allergen notes", 1000)}
                <label>
                  Recipe photo
                  <Field
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    key={card.id + card.revision}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      setBusy(true);
                      report("");
                      try {
                        setPhoto(await resize(file));
                        setDirty(true);
                      } catch {
                        report("Choose a smaller JPEG, PNG or WebP photo.");
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                </label>
                {src && (
                  <>
                    <img src={src} alt={b.name} width={220} height={150} />
                    <button
                      type="button"
                      onClick={() => {
                        setPhoto(null);
                        setDirty(true);
                      }}
                    >
                      Remove photo
                    </button>
                  </>
                )}
              </fieldset>
            </form>
          )}
        </div>
      </div>
    );
  }

  return Editor;
}
