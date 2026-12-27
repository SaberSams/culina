/** Expands nested recipes and estimates ingredient demand, costs and stock needs. */
import { UNIT_FACTORS } from "@sabersams/culina-core/units";
import { add, decimal, div, mul, ratio } from "./ratio.js";

const zero = ratio(0n);
const one = ratio(1n);

// The numeric planning API supplies decimal measurements, sometimes in exponential notation.
// Keep the input's full decimal spelling through scaling, aggregation and stock subtraction.
function measurement(value) {
  const [mantissa, exponent = "0"] = String(value).split("e");
  const scale = (mantissa.split(".")[1]?.length ?? 0) - Number(exponent);
  const digits = BigInt(mantissa.replace(".", ""));
  return scale < 0 ? ratio(digits * 10n ** BigInt(-scale)) : ratio(digits, 10n ** BigInt(scale));
}

function numeric({ n, d }) {
  // Scale before converting so a large denominator cannot turn a small quantity into zero.
  const places = Math.max(0, 20 + String(d).length - String(n).length);
  return Number(`${(n * 10n ** BigInt(places)) / d}e-${places}`);
}

function purchase(needed, par, onHand) {
  if (onHand === null || (par !== null && !nonnegative(par))) return null;
  const minimum = measurement(par ?? 0);
  const target = needed.n * minimum.d > minimum.n * needed.d ? needed : minimum;
  const stock = measurement(onHand);
  const difference = target.n * stock.d - stock.n * target.d;
  return difference > 0n ? ratio(difference, target.d * stock.d) : zero;
}

function packageCount(quantity, size) {
  if (quantity === null || !positive(size)) return null;
  const { n, d } = div(quantity, measurement(size));
  const count = Number((n + d - 1n) / d);
  return Number.isSafeInteger(count) ? count : null;
}

const positive = (n) => typeof n === "number" && Number.isFinite(n) && n > 0;
const nonnegative = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0;

// Express mass and volume in pounds and cups so configured densities apply directly.
const units = new Map([
  ["cups", ["volume", one]],
  ["tsp", ["volume", ratio(1n, 48n)]],
  ["piece", ["count", one]],
  ["pieces", ["count", one]],
  ["container", ["container", one]],
  ["preportioned container", ["container", one]],
]);
for (const [key, { dimension, factor }] of Object.entries(UNIT_FACTORS)) {
  if (dimension === "count") continue;
  const basis = dimension === "mass" ? UNIT_FACTORS.lb : UNIT_FACTORS.cup;
  units.set(key === "oz" ? "oz weight" : key, [
    dimension,
    div(decimal(factor), decimal(basis.factor)),
  ]);
}

export function createPlanner(db, config = {}) {
  // Duplicate IDs cannot safely select a price, recipe or archive state.
  function index(rows) {
    const byId = new Map();
    for (const row of rows) byId.set(row.id, byId.has(row.id) ? null : row);
    return byId;
  }
  const recipes = index(db.recipes.recipes);
  const ingredients = index(db.ingredients.ingredients);
  const explicit = (unit) => typeof unit === "string" && unit.trim() && !/^oz$/i.test(unit.trim());
  function convertExact(q, from, to, id) {
    if (!explicit(from) || !explicit(to)) return null;
    if (from === to) return q;
    const a = units.get(from),
      b = units.get(to);
    if (!a || !b) return null;
    const scaled = div(mul(q, a[1]), b[1]);
    if (a[0] === b[0]) return scaled;
    const density = config.densityLbPerCup?.[id];
    if (!positive(density)) return null;
    if (a[0] === "volume" && b[0] === "mass") return mul(scaled, measurement(density));
    if (a[0] === "mass" && b[0] === "volume") return div(scaled, measurement(density));
    return null;
  }
  function convert(q, from, to, id) {
    if (!nonnegative(q)) return null;
    const quantity = convertExact(measurement(q), from, to, id);
    return quantity === null ? null : numeric(quantity);
  }
  function expandExact(id, servings) {
    if (!positive(servings)) throw Error("Servings must be positive");
    const demand = new Map(),
      issues = new Set(),
      estimates = new Set();
    function walk(key, q, unit, trail) {
      if (trail.includes(key) || trail.length >= 48) {
        issues.add(key + ": circular or excessively deep recipe");
        return;
      }
      const r = recipes.get(key);
      if (!r || r.archived || !r.ingredients?.length) {
        issues.add(key + ": missing, duplicate, archived or empty recipe");
        return;
      }
      const y = config.yieldOverrides?.[key];
      if (!y || !positive(y.quantity) || !explicit(y.unit)) {
        issues.add(key + ": missing or ambiguous yield");
        return;
      }
      if (!y.verified) estimates.add(key + ": provisional yield");
      const amount = convertExact(q, unit, y.unit, key);
      if (!amount) {
        issues.add(key + ": incompatible output unit " + unit + " / " + y.unit);
        return;
      }
      const batches = div(amount, measurement(y.quantity));
      r.ingredients.forEach((line, n) => {
        const label = key + ":" + n + " " + line.name,
          override = config.lineOverrides?.[key + ":" + n];
        if (override?.exclude) {
          estimates.add(label + ": " + (override.reason || "excluded by planning override"));
          return;
        }
        if (line.kind === "intermediate") return;
        if (!!line.recipeId === !!line.ingredientId) {
          issues.add(label + ": link one ingredient or recipe");
          return;
        }
        const qty = override?.quantity ?? line.amount?.quantity,
          u = override?.unit ?? line.amount?.unit;
        if (!positive(qty) || !explicit(u)) {
          issues.add(
            label + ": unresolved measurement (" + (line.amount?.display ?? u ?? "missing") + ")",
          );
          return;
        }
        const basis = override?.basis ?? (line.stage === "serving" ? "serving" : "batch");
        if (basis !== "batch" && !(basis === "serving" && y.unit === "serving")) {
          issues.add(label + ": invalid scaling basis for " + y.unit);
          return;
        }
        const scaled = mul(measurement(qty), basis === "serving" ? amount : batches);
        if (line.recipeId) {
          walk(line.recipeId, scaled, u, [...trail, key]);
          return;
        }
        const i = ingredients.get(line.ingredientId);
        if (!i || i.archived) {
          issues.add(label + ": unknown, duplicate or archived ingredient");
          return;
        }
        const target = i.inventory?.unit,
          converted = convertExact(scaled, u, target, i.id);
        if (!converted) {
          issues.add(label + ": cannot convert " + u + " to " + target);
          return;
        }
        demand.set(i.id, add(demand.get(i.id) ?? zero, converted));
      });
    }
    walk(id, measurement(servings), config.yieldOverrides?.[id]?.unit, []);
    return { demand, issues: [...issues], estimates: [...estimates] };
  }
  function expand(id, servings = 1) {
    const { demand, issues, estimates } = expandExact(id, servings);
    return {
      ingredients: [...demand].map(([ingredientId, quantity]) => ({
        ingredientId,
        quantity: numeric(quantity),
        unit: ingredients.get(ingredientId).inventory.unit,
      })),
      issues,
      estimates,
    };
  }
  function cost(id, servings = 1) {
    const result = expand(id, servings),
      issues = [...result.issues];
    let knownIngredientCost = 0;
    const lines = result.ingredients.map((line) => {
      const i = ingredients.get(line.ingredientId),
        p = i.purchasing ?? {};
      const q = convert(line.quantity, line.unit, p.unit, i.id);
      const cost =
        q !== null && positive(p.packageQuantity) && nonnegative(p.packageCost)
          ? (q / p.packageQuantity) * p.packageCost
          : null;
      if (cost === null) issues.push(i.id + ": missing price, package size or conversion");
      else knownIngredientCost += cost;
      return { ...line, cost };
    });
    const ingredientCost = issues.length ? null : knownIngredientCost;
    const packaging = config.packagingCostPerServing?.[id],
      price = config.sellingPrices?.[id];
    const directCost =
      ingredientCost !== null && nonnegative(packaging)
        ? ingredientCost + packaging * servings
        : null;
    const revenue = positive(price) ? price * servings : null;
    return {
      ...result,
      ingredients: lines,
      issues,
      knownIngredientCost,
      ingredientCost,
      directCost,
      revenue,
      foodCostPercent:
        ingredientCost !== null && revenue !== null ? (100 * ingredientCost) / revenue : null,
      contributionBeforeLaborAndOverhead:
        directCost !== null && revenue !== null ? revenue - directCost : null,
    };
  }
  function forecast(orders = config.forecast || {}) {
    const demand = new Map(),
      issues = [],
      estimates = [];
    for (const [id, count] of Object.entries(orders)) {
      if (!nonnegative(count) || !Number.isInteger(count)) throw Error("Invalid order count " + id);
      if (!count) continue;
      const r = expandExact(id, count);
      issues.push(...r.issues.map((x) => id + ": " + x));
      estimates.push(...r.estimates);
      for (const [key, quantity] of r.demand)
        demand.set(key, add(demand.get(key) ?? zero, quantity));
    }
    return {
      issues,
      estimates: [...new Set(estimates)],
      complete: issues.length === 0,
      items: [...ingredients.values()]
        .filter((i) => i && !i.archived)
        .map((i) => {
          const stock = config.stockOnHand?.[i.id],
            onHand = nonnegative(stock) ? stock : null,
            needed = demand.get(i.id) ?? zero,
            par = i.inventory?.parLevel ?? null,
            reorder = i.inventory?.reorderPoint ?? null;
          const buy = issues.length ? null : purchase(needed, par, onHand);
          const p = i.purchasing ?? {},
            converted = buy === null ? null : convertExact(buy, i.inventory?.unit, p.unit, i.id);
          return {
            ingredientId: i.id,
            unit: i.inventory?.unit,
            onHand,
            knownDemand: numeric(needed),
            par,
            reorder,
            belowReorder: onHand === null || reorder === null ? null : onHand <= reorder,
            suggestedMinimumPurchase: buy === null ? null : numeric(buy),
            packages: packageCount(converted, p.packageQuantity),
          };
        }),
    };
  }
  return { expand, cost, forecast, convert };
}
