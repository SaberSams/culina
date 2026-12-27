"use client";
import { useState } from "react";
import { margin, usd, type Estimate } from "./index.js";
type Option = { label: string; units: number; priceCents: number | null };
function cents(s: string) {
  return /^\d{1,8}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
}
export function Calculator({
  estimate: report,
  options = [],
}: {
  estimate:
    | Estimate
    | (Pick<Estimate, "cents" | "perPiece" | "issues"> & {
        parts: { label: string; cents: number; quote: { date: string; source: string } }[];
      });
  options?: Option[];
}) {
  const [output, setOutput] = useState(String(report.perPiece ?? ""));
  const [pack, setPack] = useState("1");
  const [price, setPrice] = useState("");
  const [extra, setExtra] = useState("");
  if (report.cents === null)
    return (
      <section role="status">
        <h3>Cost incomplete</h3>
        <ul>
          {report.issues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
        <p>Resolve these items before calculating totals or margins.</p>
      </section>
    );
  const whole = (s: string) => /^\d{1,6}$/.test(s) && Number(s) > 0;
  const valid = whole(output),
    extras = cents(extra || "0"),
    sale = cents(price);
  const batch = report.cents;
  function result(units: number, amount: number | null, other: number | null) {
    if (!valid || other === null || amount === null || units < 1 || units > 999999) return null;
    try {
      const m = margin(batch, Number(output), units, amount, other)!;
      return (
        <span>
          Cost {usd(m.cost)} · {m.profit < 0 ? "Loss" : "Profit"} {usd(Math.abs(m.profit))} · Margin{" "}
          {m.percent === null ? "undefined at $0" : m.percent.toFixed(1) + "%"}
        </span>
      );
    } catch {
      return <span>Amount out of range</span>;
    }
  }
  return (
    <section>
      <h3>Recipe cost · {usd(batch)}</h3>
      <label>
        Finished pieces or portions per recipe
        <input
          type="number"
          min="1"
          max="999999"
          value={output}
          onChange={(e) => setOutput(e.target.value)}
        />
      </label>
      {valid ? (
        <p>Cost per piece · {usd(Math.round(batch / Number(output)))}</p>
      ) : (
        <p>Enter the confirmed yield to see unit costs and margins.</p>
      )}
      {options.map((o, i) => (
        <p key={i}>
          <b>{o.label}</b> {o.priceCents === null ? "No sale price" : usd(o.priceCents)} ·{" "}
          {result(o.units, o.priceCents, 0)}
        </p>
      ))}
      <h3>Price scenario</h3>
      <label>
        Pieces per sale
        <input type="number" min="1" value={pack} onChange={(e) => setPack(e.target.value)} />
      </label>
      <label>
        Selling price ($)
        <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
      </label>
      <label>
        Other costs per sale ($, optional)
        <input
          inputMode="decimal"
          placeholder="0.00"
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
        />
      </label>
      <p aria-live="polite">
        {(whole(pack) && result(Number(pack), sale, extras)) ||
          "Enter yield, pack size and price in dollars and cents."}
      </p>
      <details>
        <summary>Ingredient breakdown</summary>
        {report.parts.map(({ label, quote, cents }, i) => (
          <p key={i}>
            {label} · {usd(cents)} · {quote.date} · {quote.source}
          </p>
        ))}
        <p>Line costs are rounded for display. The recipe total is rounded once.</p>
      </details>
    </section>
  );
}
