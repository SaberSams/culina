import { test } from "node:test";
import assert from "node:assert/strict";
import { createPlanner } from "@sabersams/culina-costing/planning";

function fixture(unit) {
  const input = {
    id: "stock",
    inventory: { unit },
    purchasing: { unit, packageQuantity: 2, packageCost: 8 },
  };
  const base = {
    id: "base",
    ingredients: [{ ingredientId: input.id, name: "Stock", amount: { quantity: 2, unit } }],
  };
  const item = {
    id: "item",
    category: "custom",
    ingredients: [{ recipeId: base.id, name: "Base", amount: { quantity: 2, unit: "oz" } }],
  };
  return { recipes: { recipes: [item, base] }, ingredients: { ingredients: [input] } };
}

const config = {
  yieldOverrides: {
    item: { quantity: 4, unit: "serving", verified: true },
    base: { quantity: 1, unit: "cup", verified: true },
  },
  lineOverrides: { "item:0": { unit: "fl oz", basis: "serving" } },
  stockOnHand: { stock: 1 },
  packagingCostPerServing: { item: 0.25 },
  sellingPrices: { item: 5 },
};

test("separate installations can interpret identical line references by serving or batch", () => {
  const liquid = createPlanner(fixture("cup"), config);
  const solid = createPlanner(fixture("lb"), {
    ...config,
    yieldOverrides: { ...config.yieldOverrides, base: { quantity: 1, unit: "lb", verified: true } },
    lineOverrides: { "item:0": { unit: "oz weight", basis: "batch" } },
  });
  // Eight servings need 16 fluid ounces (two batches) or four weight ounces (a quarter batch).
  const cost = liquid.cost("item", 8);
  assert.deepEqual(
    [cost.ingredientCost, cost.directCost, cost.contributionBeforeLaborAndOverhead],
    [16, 18, 22],
  );
  assert.equal(solid.cost("item", 8).ingredientCost, 2);
  const forecast = liquid.forecast({ item: 8 });
  assert.equal(forecast.complete, true);
  assert.deepEqual([forecast.items[0].knownDemand, forecast.items[0].packages], [4, 2]);
});

test("historical categories and identifiers cannot resolve missing yields or ounces", () => {
  const data = fixture("cup");
  const [item, base] = data.recipes.recipes;
  item.category = "assembly";
  item.ingredients[0].recipeId = base.id = "S02";
  const yields = { item: config.yieldOverrides.item, S02: config.yieldOverrides.base };
  assert.match(createPlanner(data).expand("item").issues[0], /yield/);
  const planner = createPlanner(data, { ...config, yieldOverrides: yields, lineOverrides: {} });
  assert.equal(planner.convert(1, "oz", "oz"), null);
  assert.match(planner.cost("item").issues[0], /unresolved measurement/);
  assert.equal(planner.cost("item").ingredientCost, null);
  const forecast = planner.forecast({ item: 4 });
  assert.equal(forecast.complete, false);
  assert.equal(forecast.items[0].packages, null);
  assert.equal(
    createPlanner(data, { ...config, yieldOverrides: yields }).cost("item", 8).ingredientCost,
    16,
  );
});

test("missing, duplicate, archived and conflicting dependencies block totals", () => {
  for (const change of [
    (data) => data.recipes.recipes.pop(),
    (data) => data.recipes.recipes.push(data.recipes.recipes[1]),
    (data) => (data.recipes.recipes[1].archived = true),
    (data) => (data.recipes.recipes[0].ingredients[0].ingredientId = "stock"),
    (data) => delete data.recipes.recipes[1].ingredients[0].amount,
    (data) => delete data.ingredients.ingredients[0].inventory,
    (data) => data.ingredients.ingredients.push(data.ingredients.ingredients[0]),
  ]) {
    const data = fixture("cup");
    change(data);
    const planner = createPlanner(data, config);
    assert.equal(planner.forecast({ item: 1 }).complete, false);
    assert.equal(planner.cost("item").directCost, null);
  }
  const data = fixture("cup");
  delete data.ingredients.ingredients[0].purchasing;
  assert.match(createPlanner(data, config).cost("item").issues[0], /missing price/);
});

test("explicit stages and overrides control scaling independently of names", () => {
  const data = fixture("cup");
  const item = data.recipes.recipes[0];
  item.category = "beverage";
  data.ingredients.ingredients[0].id = "ice";
  const line = { ingredientId: "ice", name: "Input", amount: { quantity: 1, unit: "cup" } };
  item.ingredients = [line];
  const settings = { yieldOverrides: config.yieldOverrides };
  assert.equal(createPlanner(data, settings).cost("item", 8).ingredientCost, 8);
  line.stage = "serving";
  assert.equal(createPlanner(data, settings).cost("item", 8).ingredientCost, 32);
  const withBasis = (basis) =>
    createPlanner(data, { ...settings, lineOverrides: { "item:0": { basis } } });
  assert.equal(withBasis("batch").cost("item", 8).ingredientCost, 8);
  assert.equal(withBasis("unknown").cost("item", 8).ingredientCost, null);
});

test("a cycle reports an incomplete forecast without losing independent demand", () => {
  const data = fixture("cup");
  data.recipes.recipes[0].ingredients[0].recipeId = "item";
  const forecast = createPlanner(data, config).forecast({ item: 1, base: 2 });
  assert.equal(forecast.complete, false);
  assert.match(forecast.issues[0], /circular/);
  assert.equal(forecast.items[0].knownDemand, 4);
  assert.equal(forecast.items[0].suggestedMinimumPurchase, null);
});

test("package boundaries preserve exact demand, stock offsets and genuine shortages", () => {
  const data = fixture("kg");
  const stock = data.ingredients.ingredients[0];
  const line = data.recipes.recipes[1].ingredients[0];
  stock.purchasing.packageQuantity = 0.3;
  line.amount.quantity = 0.1;
  const plan = (base, onHand = 0) =>
    createPlanner(data, { ...config, stockOnHand: { stock: onHand } }).forecast({ base }).items[0];
  assert.equal(plan(3).packages, 1);
  assert.equal(plan(6).packages, 2);
  assert.equal(plan(3).knownDemand, 0.3);
  assert.equal(plan(3, 0.3).packages, 0);
  assert.equal(plan(3, 0.3).suggestedMinimumPurchase, 0);
  assert.equal(plan(7, 0.1).packages, 2);
  assert.equal(plan(7, 0.09999999999999999).packages, 3);
  assert.equal(plan(1, null).packages, null);
  line.amount.quantity = 0.30000000000000004;
  assert.equal(plan(1).packages, 2);
  stock.inventory.parLevel = 0.9;
  assert.equal(plan(1, 0.6).packages, 1);
  delete stock.inventory.parLevel;
  stock.purchasing.packageQuantity = 3e-8;
  line.amount.quantity = 1e-8;
  assert.equal(plan(3).packages, 1);
  assert.equal(plan(3, 2.999999999999999e-8).packages, 1);
  stock.purchasing.packageQuantity = Number.MIN_VALUE;
  assert.equal(plan(1).packages, null);
  line.amount.quantity = Number.MIN_VALUE;
  assert.equal(plan(1).suggestedMinimumPurchase, Number.MIN_VALUE);
  assert.equal(plan(1).packages, 1);

  line.amount = { quantity: 100, unit: "g" };
  stock.purchasing = { unit: "g", packageQuantity: 300 };
  assert.equal(plan(3).knownDemand, 0.3);
  assert.equal(plan(3).packages, 1);
  assert.equal(plan(4).packages, 2);
});

test("forecast combines nested demand and unit conversions before rounding packages", () => {
  const data = fixture("cup");
  const [item, base] = data.recipes.recipes;
  const stock = data.ingredients.ingredients[0];
  base.ingredients[0].amount.quantity = 0.1;
  item.ingredients.push({
    ingredientId: "stock",
    name: "Extra",
    amount: { quantity: 0.1, unit: "cup" },
  });
  stock.purchasing = { unit: "fl oz", packageQuantity: 2.4 };
  const planner = createPlanner(data, { ...config, stockOnHand: { stock: 0 } });
  const order = { item: 4, base: 1 };
  const result = planner.forecast(order);
  assert.equal(result.complete, true);
  assert.equal(result.items[0].knownDemand, 0.3);
  assert.equal(result.items[0].packages, 1);
  assert.doesNotThrow(() => JSON.stringify(result));
  const incomplete = planner.forecast({ ...order, missing: 1 });
  assert.equal(incomplete.complete, false);
  assert.equal(incomplete.items[0].packages, null);
  assert.equal(incomplete.items[0].knownDemand, 0.3);

  base.ingredients[0].amount = { quantity: 0.1, unit: "tsp" };
  stock.purchasing = { unit: "oz weight", packageQuantity: 0.01 };
  const dense = createPlanner(data, {
    ...config,
    densityLbPerCup: { stock: 0.1 },
    stockOnHand: { stock: 0 },
  });
  assert.equal(dense.forecast({ base: 3 }).items[0].packages, 1);
  assert.equal(dense.forecast({ base: 4 }).items[0].packages, 2);
});
