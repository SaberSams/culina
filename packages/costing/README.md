# Culina costing

An owner-only USD ingredient estimator. Provide active recipe cards and dated quotes ordered newest first within each Pacific calendar date. A quote expresses the total price of a positive quantity in the supplied unit. A missing price or a currency other than USD blocks the estimate, even if an older quote exists. Never send quotes or private cards to customer components.

Use estimate(cards, quotes, recipeId, asOf, runs) for a whole number of recipe batches. The selected date changes prices only. Persist the result with the recipe revision when preserving historical production. Prices are apportioned as exact fractions. Recipe costs are rounded once to integer cents, and display lines are rounded independently. Use margin(batchCents, yieldPieces, saleUnits, revenueCents, extraCents) for scenario pricing. Margin percentage is null at zero revenue. Unknown batch cost returns null. Runs, piece yields and sale unit counts must be whole numbers from 1 to 999,999. These are ingredient margins and exclude unentered expenses.

Use explicit quantities such as 250 g, 1 1/2 cups, 1 tbsp, 2 each or 6 pieces. For ounces use oz weight or fl oz. The estimator requires compatible dimensions and explicit subrecipe yields. It never guesses densities, alternate portions, missing units or counts per container. For free-text top-level yields the calculator requires a confirmed whole piece count. Unsupported lines produce issues and no total.

Set `stage: "serving"` on an ingredient or subrecipe line to specify its amount per serving. Its own card must give an explicit whole yield of 1 to 999,999 servings, such as `4 servings`. A piece count, weight or volume cannot establish the serving count. For example, 10 g per serving uses 40 g for that card and 80 g for two runs. The estimator applies the same rule inside each subrecipe, including fractional batches. Other stages and omitted stages give the amount per batch. Newly frozen production plans use these calculations. Existing plans keep their saved costs.

For count yields, `estimate().perPiece` is the total number of pieces across all runs. Pass it directly to `margin` with the full estimate in cents. A non-count yield or a total outside the calculator's 1–999,999 range leaves this field null.

Database quotes include the ingredient's current `archived` flag. Custom quote providers should supply it too. An archived ingredient makes a new estimate incomplete. Existing frozen production costs are unchanged. Do not multiply the returned total or piece count by the number of runs a second time.

## Public entry points

- Root: estimate, margin, validDay, pacificDay, usd and associated types.
- /calculator: React Calculator.
- /planning: createPlanner (pure calculations over supplied recipe and ingredient data, with explicit yield and density configuration).
- /prices: priceBook, freezeCosts, performance, receiptPrices, priceRows (keep price data private).
- /production: production (server-side production workflow).

Price-book and production persistence require an explicitly configured schema and application-provided database adapter; initialization of the kitchen database alone does not install those application tables.

## Planning configuration

The `/planning` entry accepts the existing nested data shape (`data.recipes.recipes` and `data.ingredients.ingredients`). It plans in numeric inventory units. Use the root estimator for recipe cards and dated quotes.

**Upgrade from 0.1.0.** Supply a yield for every recipe, including single-serving assemblies. Categories and identifiers no longer determine yields, ounce dimensions or serving quantities. These guesses could change purchases when unrelated installations reused an ID. Review overrides whenever lines are reordered. Keys combine the parent recipe ID and zero-based line index.

```js
const config = {
  yieldOverrides: {
    item: { quantity: 4, unit: "serving", verified: true },
    base: { quantity: 1, unit: "cup", verified: true },
  },
  lineOverrides: { "item:0": { unit: "fl oz", basis: "serving" } },
};
```

For an item using two fluid ounces of base per serving, eight servings consume two cups. Use `basis: "batch"` for two ounces per four-serving batch. Lines default to batch scaling unless marked `stage: "serving"`. Serving scaling requires a serving yield. The requested quantity is in the root yield unit. Unverified yields and explicit exclusions produce estimates.

Replace bare ounces with `fl oz` or `oz weight` throughout the input, including stock and purchasing units. Normalize scoop numbers and annotated measurements to confirmed quantities and units. Set a serving basis explicitly for formerly inferred per-serving additions. Cross-dimension conversions require positive `densityLbPerCup` keyed by ingredient or recipe ID.

Forecasts use the decimal spelling of each input number. Recipe scaling, stock offsets, mass and volume conversions, and package division use exact fractions. Three servings at 0.1 kg each need one 0.3 kg package. An input of 0.30000000000000004 kg needs two. Pass the original measurements to the planner to avoid introducing floating-point errors before forecasting. A package count outside JavaScript's safe integer range returns null.

Inspect `issues` before using totals. Missing or circular references now report issues instead of throwing. Incomplete demand leaves known quantities visible but suppresses purchase recommendations. Forecast completeness describes demand only. Missing stock or package data can still leave purchases or package counts null. Missing prices block ingredient totals. Invalid order counts and nonpositive requested quantities still throw.

## Example

```js
import { margin } from "@sabersams/culina-costing";

console.log(margin(600, 12, 6, 1000, 50));
// { cost: 350, profit: 650, percent: 65 }
```
