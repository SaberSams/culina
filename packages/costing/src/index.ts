import { add, decimal, div, mul, ratio, type Ratio } from "./ratio.js";
import { unitDefinition } from "@sabersams/culina-core/units";

/** Each quote prices the entire stated quantity. Supply newest records first within a day. */
export type Quote = {
  ingredientId: string;
  archived?: boolean;
  name: string;
  date: string;
  unit: string;
  quantity: string;
  dollars: string | null;
  source: string;
  currency: string;
};
type Line = {
  label: string;
  amount: string;
  ingredientId: string;
  recipeId: string;
  /** Only "serving" scales by the card's serving yield. Other stages are per batch. */
  stage?: string;
};
export type Card = {
  id: string;
  archived: boolean;
  revision: number;
  body: { name: string; yield: string; lines: Line[] };
};
type Part = { label: string; quote: Quote; cents: number };
export type Estimate = {
  cents: number | null;
  issues: string[];
  parts: Part[];
  perPiece: number | null;
  asOf: string;
};
function rounded(x: Ratio) {
  const cents = Number((2n * x.n + x.d) / (2n * x.d));
  if (!Number.isSafeInteger(cents)) throw RangeError("Amount out of range");
  return cents;
}
function count(value: number) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 999999)
    throw RangeError("Invalid yield");
  return ratio(BigInt(value));
}
function quantity(value: string, unit: string) {
  const definition = unitDefinition(unit);
  const amount = mul(decimal(value), decimal(definition.factor));
  if (!amount.n) throw RangeError("Missing quantity");
  const dimension =
    definition.dimension === "count" && unit.endsWith("can") ? unit : definition.dimension;
  return { amount, dimension };
}
const aliases = new Map(
  Object.entries({
    grams: "g",
    gram: "g",
    lbs: "lb",
    cups: "cup",
    liters: "L",
    ml: "mL",
    l: "L",
    pieces: "piece",
    cookies: "piece",
    cookie: "piece",
    "oz weight": "oz",
    "oz mass": "oz",
  }),
);
function parse(raw: string) {
  // Bare ounces in legacy text may be fluid or weight. No implied density or portion.
  const m = /^(\d+(?:\.\d+)?|(?:\d+ )?\d+\/\d+)\s*([a-z][a-z ]*|(?:12|14) oz can)$/i.exec(
    raw.trim(),
  );
  if (!m || m[2] === "oz") throw RangeError("Use explicit units");
  const serving = /^servings?$/i.test(m[2]!);
  const u = serving ? "piece" : (aliases.get(m[2]!) ?? m[2]!);
  const fraction = /^(?:(\d+) )?(\d+)\/(\d+)$/.exec(m[1]!);
  const q = fraction
    ? add(decimal(fraction[1] ?? "0"), ratio(BigInt(fraction[2]!), BigInt(fraction[3]!)))
    : decimal(m[1]!);
  const basis =
    u === "tsp" || u === "tbsp"
      ? {
          dimension: "volume",
          amount: div(quantity("1", "cup").amount, ratio(u === "tsp" ? 48n : 16n)),
        }
      : quantity("1", u);
  if (!q.n) throw RangeError("Zero quantity");
  return { ...basis, serving, amount: mul(basis.amount, q) };
}
export function validDay(day: string) {
  return (
    typeof day === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day
  );
}
export function pacificDay(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" }).format(now);
}
export function estimate(
  cards: readonly Card[],
  quotes: readonly Quote[],
  id: string,
  asOf: string,
  runs = 1,
): Estimate {
  if (!validDay(asOf)) throw RangeError("Invalid price date");
  const book = new Map(cards.map((c) => [c.id, c]));
  const prices = new Map<string, Quote>();
  for (const q of quotes) {
    if (!validDay(q.date)) throw RangeError("Invalid quote date");
    if (q.date <= asOf && (prices.get(q.ingredientId)?.date ?? "") < q.date)
      prices.set(q.ingredientId, q);
  }
  const parts: Part[] = [],
    issues = new Set<string>(),
    active = new Set<string>();
  let total = ratio(0n),
    budget = 5000;
  function walk(key: string, batches: Ratio, output: ReturnType<typeof parse> | null) {
    const card = book.get(key);
    if (!card || card.archived || !card.body.lines.length) {
      issues.add("Missing, archived or empty recipe");
      return;
    }
    if (active.has(key) || active.size >= 48) {
      issues.add("Circular or excessively deep recipe");
      return;
    }
    // A fractional batch of a subrecipe still uses its own full-batch serving yield.
    const servings =
      output?.serving && output.amount.d === 1n && output.amount.n <= 999999n
        ? mul(batches, output.amount)
        : null;
    active.add(key);
    for (const line of card.body.lines) {
      if (--budget < 0) {
        issues.add("Recipe exceeds calculation limit");
        break;
      }
      const label = card.body.name + " · " + line.label;
      if (!!line.ingredientId === !!line.recipeId) {
        issues.add(label + " — link one ingredient or recipe");
        continue;
      }
      const factor = line.stage === "serving" ? servings : batches;
      if (!factor) {
        issues.add(label + " — enter a whole serving yield, such as 4 servings");
        continue;
      }
      try {
        const need = parse(line.amount);
        if (line.recipeId) {
          const child = book.get(line.recipeId);
          if (!child) {
            issues.add(label + " — missing subrecipe");
            continue;
          }
          const childYield = parse(child.body.yield);
          if (need.dimension !== childYield.dimension) throw RangeError();
          walk(child.id, mul(factor, div(need.amount, childYield.amount)), childYield);
        } else {
          const quote = prices.get(line.ingredientId);
          if (quote?.archived) {
            issues.add(label + " — archived ingredient");
            continue;
          }
          if (!quote || quote.dollars === null || quote.currency !== "USD") {
            issues.add(label + " — missing USD price");
            continue;
          }
          const priced = quantity(quote.quantity, quote.unit);
          if (need.dimension !== priced.dimension) throw RangeError();
          const cost = mul(
            mul(factor, div(need.amount, priced.amount)),
            mul(decimal(quote.dollars), ratio(100n)),
          );
          parts.push({ label, quote, cents: rounded(cost) });
          total = add(total, cost);
        }
      } catch {
        issues.add(label + " — check amount, units, price or subrecipe yield");
      }
    }
    active.delete(key);
  }
  let output = null;
  const root = book.get(id);
  if (root) {
    try {
      output = parse(root.body.yield);
    } catch {
      /* A batch-only card can still be costed with a free-text yield. */
    }
  }
  walk(id, count(runs), output);
  let perPiece: number | null = null;
  if (!issues.size && output?.dimension === "count" && output.amount.d === 1n) {
    const pieces = output.amount.n * BigInt(runs);
    if (pieces <= 999999n) perPiece = Number(pieces);
  }
  let cents = null;
  try {
    if (!issues.size) cents = rounded(total);
  } catch {
    issues.add("Total exceeds supported range");
  }
  return { cents, issues: [...issues], parts, perPiece, asOf };
}
/** Prorate the batch across the requested pack, keeping zero revenue distinct from unknown cost. */
export function margin(
  batchCents: number | null,
  yieldPieces: number,
  units: number,
  revenue: number,
  extras = 0,
) {
  if (batchCents === null) return null;
  for (const v of [batchCents, revenue, extras])
    if (!Number.isSafeInteger(v) || v < 0) throw RangeError("Invalid cents");
  const cost = rounded(
    add(
      mul(ratio(BigInt(batchCents)), div(count(units), count(yieldPieces))),
      ratio(BigInt(extras)),
    ),
  );
  const profit = revenue - cost;
  return { cost, profit, percent: revenue ? (profit * 100) / revenue : null };
}
export function usd(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}
