/** Kitchen reference view with temporary batch sizing and a dedicated landscape print card. */
"use client";
import { useRef, useState, useEffect } from "react";
import {
  batch,
  decimal,
  weightTargets,
  packageFactor,
} from "@sabersams/culina-kitchen/recipe-scale";
import { lineLabel } from "@sabersams/culina-kitchen/cards";
import type { Body, Card } from "@sabersams/culina-kitchen";
import { Field } from "./controls.js";

type Props = {
  card: Card;
  cardSize?: "3x5" | "4x6" | undefined;
  cards: Card[];
  src: string;
  summary: { names: string[]; pending: string[] };
  edit: (body: Body) => void;
};
export default function Reader({ card, cards, src, summary, edit, cardSize = "3x5" }: Props) {
  const [expanded, expand] = useState(false);
  const [factor, setFactor] = useState(1);
  const targets = weightTargets(card.body);
  const [index, select] = useState(0);
  const target = targets[index];
  const [unit, setUnit] = useState(target?.unit || "lb");
  const [weight, setWeight] = useState<string | null>(null);
  const [overflow, setOverflow] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const b: Body = batch(card.body, factor);
  const entered = weight === null ? factor : packageFactor(target, weight, unit);
  const valid = entered >= 0.01 && entered <= 100;
  function resize(value: number) {
    setWeight(null);
    setFactor(value);
  }
  // Measure the configured landscape card before printing. Long custom cards can flow onto extra sheets.
  useEffect(() => {
    const page = sheet.current;
    function fit() {
      if (!page) return false;
      for (let size = 10; size >= 7; size -= 0.25) {
        page.style.fontSize = size + "pt";
        if (page.offsetHeight <= (cardSize === "4x6" ? 352 : 256)) return false;
      }
      return true;
    }
    const extra = fit();
    const frame = requestAnimationFrame(() => setOverflow(extra));
    return () => cancelAnimationFrame(frame);
  }, [card, cards, factor, summary, cardSize]);
  const content = (
    <>
      <div className="read-title">
        <strong>{b.name}</strong>
        <span>{card.reference}</span>
      </div>
      <div className="read-info">
        <div>
          <b>Yield</b> {b.yield} {factor !== 1 && <b>· {decimal(factor)}× batch</b>}
        </div>
        {b.portion && (
          <div>
            <b>Portion</b> {b.portion}
          </div>
        )}
        {b.equipment && (
          <div>
            <b>Equipment</b> {b.equipment}
          </div>
        )}
        {(b.prep || b.cook) && (
          <div>
            {b.prep && <span>Prep {b.prep} min </span>}
            {b.cook && <span>Cook {b.cook} min</span>}
          </div>
        )}
      </div>
      <div className="read-columns">
        <div>
          <strong>Ingredients</strong>
          {b.lines.map((l, i) => (
            <div key={i} className="read-line">
              <span>{l.amount}</span>
              <b>
                {lineLabel(l, cards)}
                {l.stage && " · " + l.stage}
              </b>
            </div>
          ))}
        </div>
        <div>
          <strong>Directions</strong>
          <ol>
            {b.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
      </div>
      {b.storage && (
        <div className="read-storage">
          <b>Storage &amp; food safety</b> {b.storage}
        </div>
      )}
      <div className="read-allergens">
        <b>Expected allergens</b> {summary.names.join(", ") || "None recorded"}
        {summary.pending.length > 0 && " · Verify labels"}
      </div>
      <div className="read-notes">
        <b>Notes</b> {b.notes}
      </div>
    </>
  );
  return (
    <>
      <div className="admin-card rc-scale">
        <div className="rc-bar">
          <button className="rc-mobile" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            {expanded ? "Hide scale" : "Scale batch"} · {decimal(factor)}×
          </button>
          <label className="rc-wide" htmlFor="batch-size">
            Batch size · {decimal(factor)}×
          </label>
          {factor !== 1 && <button onClick={() => resize(1)}>Reset</button>}
          <button className="admin-primary" disabled={!valid} onClick={() => window.print()}>
            Print {cardSize === "4x6" ? "4 × 6" : "3 × 5"}
          </button>
        </div>
        <div className={expanded ? "" : "rc-collapsed"}>
          <Field
            aria-label="Batch size"
            id="batch-size"
            type="range"
            min={Math.min(0.1, factor)}
            max={Math.max(5, factor)}
            step="any"
            value={factor}
            onChange={(e) => resize(Math.max(0.01, Math.round(Number(e.target.value) * 100) / 100))}
          />
          <div className="rc-bar rc-presets">
            {[0.25, 0.5, 1, 1.5, 2, 3, 5].map((n) => (
              <button key={n} aria-pressed={factor === n} onClick={() => resize(n)}>
                {n}×
              </button>
            ))}
          </div>
          {target && (
            <div className="rc-target">
              {targets.length > 1 ? (
                <select
                  aria-label="Ingredient to match"
                  value={index}
                  onChange={(e) => {
                    const i = Number(e.target.value);
                    select(i);
                    setUnit(targets[i]?.unit ?? unit);
                    setWeight(null);
                  }}
                >
                  {targets.map((t, i) => (
                    <option key={i} value={i}>
                      {t.label}
                    </option>
                  ))}
                </select>
              ) : (
                <b>{target.label}</b>
              )}
              <label>
                Package weight
                <Field
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={weight ?? decimal(factor / packageFactor(target, 1, unit))}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setWeight(raw);
                    const next = packageFactor(target, raw, unit);
                    if (next >= 0.01 && next <= 100) setFactor(next);
                  }}
                />
              </label>
              <label>
                Unit
                <select
                  value={unit}
                  onChange={(e) => {
                    setUnit(e.target.value);
                    setWeight(null);
                  }}
                >
                  {["lb", "oz", "kg", "g"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
        {!valid && (
          <div role="alert">
            Enter a weight for 0.01–100 batches. The last valid preview is shown.
          </div>
        )}
        {factor !== 1 && (
          <>
            <small>
              Preview only. Check amounts in the directions and any ranges. Serving measures stay
              fixed.
            </small>
            {!card.archived && (
              <button className="admin-secondary" disabled={!valid} onClick={() => edit(b)}>
                Edit scaled recipe
              </button>
            )}
          </>
        )}
        {overflow && <small>Long card · prints on more than one sheet.</small>}
      </div>
      <div className="rc-paper rc-readable">{content}</div>
      <div className="rc-print" data-card-size={cardSize} ref={sheet} aria-hidden="true">
        {content}
      </div>
      <div className="admin-card read-extra">
        {src && <img src={src} alt={b.name} width={260} height={180} />}
        {summary.pending.length > 0 && (
          <p>Verify ingredients and supplier labels for {summary.pending.join(", ")}.</p>
        )}
        {b.allergenNote && <p>{b.allergenNote}</p>}
        {b.method && (
          <details>
            <summary>Full instructions · original batch</summary>
            <p>{b.method}</p>
          </details>
        )}
      </div>
    </>
  );
}
