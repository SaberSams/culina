"use client";
import { useActionState, useState } from "react";
import type { Market, Choice, Pack, Size } from "./production-types.ts";
import { Field, Notice } from "./controls.tsx";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindForms({
  updateProduction,
}: {
  updateProduction: (previous: string, data: FormData) => Promise<string>;
}) {
  function NumberField({
    name,
    label,
    values,
    set,
    positive = false,
    optional = false,
  }: {
    name: string;
    label: string;
    values: Record<string, string>;
    set: (v: Record<string, string>) => void;
    positive?: boolean;
    optional?: boolean;
  }) {
    return (
      <label>
        {label}
        <Field
          type="number"
          inputMode="numeric"
          min={positive ? 1 : 0}
          max="999999"
          required={!optional}
          step="1"
          name={name}
          value={values[name] ?? ""}
          onChange={(e) => set({ ...values, [name]: e.target.value })}
        />
      </label>
    );
  }
  type Stage =
    | { intent: "plan"; chosen: Choice; market: Market }
    | { intent: "pack"; sizes: Pack[]; expected: number }
    | { intent: "close"; sizes: Pack[]; prepared: number };
  function Counts({ id, stage }: { id: string; stage: Stage }) {
    const [error, submit, busy] = useActionState(updateProduction, "");
    const [values, set] = useState<Record<string, string>>(() => {
      const start: Record<string, string> = {};
      if (stage.intent === "plan") {
        start.samples = "0";
        for (const size of stage.chosen.sizes) start["pack" + size.units] = "0";
      }
      if (stage.intent === "pack") {
        let packed = 0;
        for (const size of stage.sizes) {
          start["pack" + size.units] = String(size.count);
          packed += size.count * size.units;
        }
        start.loose = String(stage.expected - packed);
      }
      return start;
    });
    const sizes: Size[] = stage.intent === "plan" ? stage.chosen.sizes : stage.sizes;
    const qty = (key: string) => Number(values[key] || 0);
    const count = sizes.reduce((sum, p) => sum + p.units * qty("pack" + p.units), 0);
    const target = count + qty("samples"),
      runs = qty("perBatch") ? Math.ceil(target / qty("perBatch")) : 0;
    const expected = runs * qty("perBatch");
    const [edited, setEdited] = useState(false);
    const fields = {
      values,
      set: (next: Record<string, string>) => {
        setEdited(true);
        set(next);
      },
    };
    const required = [
      ...sizes.map((p) => "pack" + p.units),
      ...(stage.intent === "close" ? ["sampled", "wasted", "remaining"] : ["prepared", "loose"]),
    ];
    const complete = required.every((k) => /^\d{1,6}$/.test(values[k] ?? ""));
    const gap =
      stage.intent === "close"
        ? stage.prepared - count - qty("sampled") - qty("wasted") - qty("remaining")
        : qty("prepared") - count - qty("loose");
    return (
      <form action={submit} onSubmit={() => setEdited(false)}>
        <Field type="hidden" name="intent" value={stage.intent} />
        <Field type="hidden" name="id" value={id} />
        {stage.intent === "plan" && (
          <>
            <Field type="hidden" name="market" value={stage.market.id} />
            <Field type="hidden" name="marketRevision" value={stage.market.revision} />
            <Field type="hidden" name="product" value={stage.chosen.id} />
            <Field type="hidden" name="productRevision" value={stage.chosen.revision} />
            <Field type="hidden" name="cardRevision" value={stage.chosen.cardRevision} />
            <p>
              Recipe {stage.chosen.reference} · {stage.chosen.yield}
            </p>
            <div className="counts">
              <NumberField {...fields} name="perBatch" positive label="Pieces per recipe" />
              <NumberField
                {...fields}
                name="grams"
                positive
                optional
                label="Dough per piece (g, optional)"
              />
            </div>
          </>
        )}
        {stage.intent === "pack" && (
          <NumberField {...fields} name="prepared" label="Actual pieces produced" positive />
        )}
        <fieldset>
          <legend>
            {
              { plan: "Packages to prepare", pack: "Packages filled", close: "Packages sold" }[
                stage.intent
              ]
            }
          </legend>
          <div className="counts">
            {sizes.map((p) => (
              <NumberField {...fields} key={p.units} name={"pack" + p.units} label={p.label} />
            ))}
          </div>
        </fieldset>
        {stage.intent === "plan" ? (
          <>
            <NumberField {...fields} name="samples" label="Extra pieces for samples" />
            <p aria-live="polite">
              {target} {target === 1 ? "piece" : "pieces"} requested
              {runs > 0 && (
                <>
                  {" "}
                  · {runs} full recipe {runs === 1 ? "batch" : "batches"} · {expected} expected ·{" "}
                  {expected - target} extra
                  {qty("grams") > 0 && <> · {expected * qty("grams")} g dough</>}
                </>
              )}
            </p>
          </>
        ) : (
          <>
            {stage.intent === "pack" ? (
              <NumberField {...fields} name="loose" label="Unpacked pieces (including samples)" />
            ) : (
              <>
                <p>
                  Count individual pieces, including any left in boxes. Enter zero where needed.
                </p>
                <div className="counts">
                  <NumberField {...fields} name="sampled" label="Sampled" />
                  <NumberField {...fields} name="wasted" label="Waste" />
                  <NumberField {...fields} name="remaining" label="Remaining" />
                </div>
              </>
            )}
            <p aria-live="polite">
              {count} {count === 1 ? "piece" : "pieces"}{" "}
              {stage.intent === "pack" ? "packed" : "sold"} ·{" "}
              {!complete
                ? "Enter all counts"
                : gap === 0
                  ? "Balanced"
                  : gap > 0
                    ? gap + " unaccounted for"
                    : -gap + " too many"}
            </p>
          </>
        )}
        {error && !edited && <Notice error>{error}</Notice>}
        <button disabled={busy}>
          {busy
            ? "Saving…"
            : { plan: "Save plan", pack: "Confirm packing", close: "Close batch" }[stage.intent]}
        </button>
      </form>
    );
  }
  function Planner({ id, markets, choices }: { id: string; markets: Market[]; choices: Choice[] }) {
    const [marketId, selectMarket] = useState(markets[0]?.id);
    const [productId, selectProduct] = useState(choices[0]?.id);
    const market = markets.find((x) => x.id === marketId) ?? markets[0];
    const chosen = choices.find((x) => x.id === productId) ?? choices[0];
    if (!market || !chosen) return null;
    return (
      <details>
        <summary>Plan a batch</summary>
        <label>
          Market
          <select value={market.id} onChange={(e) => selectMarket(e.target.value)}>
            {markets.map((m) => (
              <option key={m.id} value={m.id}>
                {m.date} · {m.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Product
          <select value={chosen.id} onChange={(e) => selectProduct(e.target.value)}>
            {choices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <Counts id={id} key={chosen.id} stage={{ intent: "plan", chosen, market }} />
      </details>
    );
  }
  function Progress({ id, stage }: { id: string; stage: Exclude<Stage, { intent: "plan" }> }) {
    const [error, submit, busy] = useActionState(updateProduction, "");
    return (
      <>
        <details>
          <summary>
            {stage.intent === "pack" ? "Record output and packing" : "Reconcile market sales"}
          </summary>
          <Counts id={id} stage={stage} />
        </details>
        {stage.intent === "pack" && (
          <details>
            <summary>Cancel this plan</summary>
            <form action={submit}>
              <Field type="hidden" name="id" value={id} />
              <Field type="hidden" name="intent" value="cancel" />
              <p>The cancelled plan stays in the history.</p>
              {error && <Notice error>{error}</Notice>}
              <button disabled={busy}>Confirm cancellation</button>
            </form>
          </details>
        )}
      </>
    );
  }

  return { Planner, Progress };
}
