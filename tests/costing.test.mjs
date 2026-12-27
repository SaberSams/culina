import { test } from "node:test";
import assert from "node:assert/strict";
import { estimate, margin, validDay, pacificDay } from "@sabersams/culina-costing";
import { createPlanner } from "@sabersams/culina-costing/planning";
import { freezeCosts } from "@sabersams/culina-costing/prices";
const day = "2026-01-02";
const quote = {
  ingredientId: "flour",
  name: "Flour",
  date: day,
  unit: "kg",
  quantity: "1",
  dollars: "4.00",
  source: "Mill",
  currency: "USD",
};
const line = { label: "Flour", amount: "125 g", ingredientId: "flour", recipeId: "" };
const card = {
  id: "cookie",
  revision: 1,
  archived: false,
  body: { name: "Cookie", yield: "12 cookies", lines: [line] },
};
const run = (quotes, lines = [line]) =>
  estimate([{ ...card, body: { ...card.body, lines } }], quotes, card.id, day);
test("as-of dates, same-day priority and missing prices differ from explicit zero", () => {
  assert.equal(validDay("2026-02-30"), false);
  assert.equal(pacificDay(new Date("2026-01-03T02:00Z")), day);
  assert.equal(
    run([{ ...quote, date: "2026-01-03", dollars: "100" }, quote, { ...quote, dollars: "9" }])
      .cents,
    50,
  );
  assert.equal(run([{ ...quote, dollars: "0" }]).cents, 0);
  for (const q of [
    { dollars: null },
    { currency: "EUR" },
    { quantity: "0" },
    { dollars: "-1" },
    { unit: "L" },
  ])
    assert.equal(run([{ ...quote, ...q }, quote]).cents, null);
  assert.equal(run([]).cents, null);
});
test("fractional costs round after aggregation and multiply through nested yields", () => {
  const base = { ...card, id: "base", body: { ...card.body, yield: "2 cups" } };
  const parent = {
    ...card,
    body: {
      ...card.body,
      lines: [{ ...line, recipeId: "base", ingredientId: "", amount: "1 1/2 cups" }],
    },
  };
  const r = estimate([parent, base], [quote], parent.id, day, 2);
  assert.deepEqual([r.cents, r.perPiece], [75, 24]);
  assert.equal(margin(r.cents, r.perPiece, 6, 500).cost, 19);
  assert.equal(run([quote]).perPiece, 12);
  assert.equal(estimate([base], [quote], base.id, day, 2).perPiece, null);
  assert.equal(estimate([card], [quote], card.id, day, 999999).perPiece, null);
  assert.equal(
    run(
      [{ ...quote, quantity: "3", unit: "g", dollars: "0.01" }],
      Array(3).fill({ ...line, amount: "1 g" }),
    ).cents,
    1,
  );
  assert.equal(
    run([{ ...quote, unit: "cup", dollars: "1.60" }], [{ ...line, amount: "1 tbsp" }]).cents,
    10,
  );
});
test("incomplete and ambiguous inputs cannot imply profit", () => {
  for (const amount of [
    "a pinch",
    "1 oz",
    "3 cups",
    "2 g or 4 g",
    "2–3 kg",
    "1/0 g",
    "0 g",
    "4",
    "1 cup per serving",
  ])
    assert.equal(run([quote], [line, { ...line, amount }]).cents, null);
  assert.equal(
    run([quote], [{ ...line, ingredientId: "", recipeId: "cookie", amount: "1 piece" }]).cents,
    null,
  );
  assert.equal(margin(null, 2, 1, 150), null);
  assert.deepEqual(margin(600, 12, 6, 1000, 50), { cost: 350, profit: 650, percent: 65 });
  assert.equal(margin(600, 12, 1, 25).profit, -25);
  assert.equal(margin(0, 12, 1, 0).percent, null);
  assert.throws(() => margin(1, 0, 1, 10));
});
test("archived ingredients invalidate new costs and forecasts without changing frozen costs", () => {
  const source = { cards: [card], quotes: [quote], day, id: card.id, product: { variants: [] } };
  const frozen = freezeCosts(source, 2);
  const archived = freezeCosts({ ...source, quotes: [{ ...quote, archived: true }] }, 2);
  assert.equal(archived.cents, null);
  assert.match(archived.issues[0], /archived ingredient/);
  assert.deepEqual([frozen.cents, frozen.perPiece], [100, 24]);
  const planner = createPlanner(
    {
      recipes: {
        recipes: [
          {
            id: card.id,
            category: "assembly",
            ingredients: [
              { ingredientId: "flour", name: "Flour", amount: { quantity: 1, unit: "lb" } },
            ],
          },
        ],
      },
      ingredients: { ingredients: [{ id: "flour", archived: true }] },
    },
    { yieldOverrides: { [card.id]: { quantity: 1, unit: "serving", verified: true } } },
  );
  assert.match(planner.cost(card.id).issues[0], /archived ingredient/);
  assert.equal(planner.cost(card.id).ingredientCost, null);
  const forecast = planner.forecast({ cookie: 1 });
  assert.equal(forecast.complete, false);
  assert.deepEqual(forecast.items, []);
});

const portion = { ...line, amount: "10 g", stage: "serving" };
const perGram = { ...quote, quantity: "100", unit: "g", dollars: "1" };
const recipe = (yieldText, lines = [portion]) => ({
  ...card,
  body: { ...card.body, yield: yieldText, lines },
});

test("each serving consumes its own quantity and batch amounts scale only by runs", () => {
  const four = recipe("4 servings");
  const source = { cards: [four], quotes: [perGram], day, id: card.id, product: { variants: [] } };
  for (const runs of [1, 2]) {
    const report = estimate(source.cards, source.quotes, card.id, day, runs);
    assert.deepEqual([report.cents, report.perPiece], [40 * runs, 4 * runs]);
    assert.equal(report.parts[0].cents, 40 * runs);
    assert.deepEqual(freezeCosts(source, runs), { ...report, prices: [] });
  }
  const mixed = recipe("4 servings", [portion, { ...line, stage: "prep" }, line]);
  const report = estimate([mixed], [perGram], card.id, day, 2);
  assert.deepEqual(
    report.parts.map((part) => part.cents),
    [80, 250, 250],
  );
  assert.equal(report.cents, 580);
  assert.equal(estimate([recipe("1 serving")], [perGram], card.id, day).cents, 10);
});

test("nested serving quantities use each card's own yield and preserve partial batches", () => {
  const base = { ...recipe("3 servings", [portion, { ...line, amount: "1 g" }]), id: "base" };
  const link = { label: "Base", amount: "1/2 serving", recipeId: base.id, ingredientId: "" };
  const parent = recipe("4 servings", [{ ...link, stage: "serving" }, link]);
  const report = estimate([parent, base], [perGram], card.id, day, 2);
  // (4 × 1/2 + 1/2) × 2 uses five servings of base. The batch ingredient costs 5/3 cents.
  assert.deepEqual([report.cents, report.perPiece, report.issues], [52, 8, []]);
  assert.deepEqual(
    report.parts.map((part) => part.cents),
    [40, 1, 10, 0],
  );
});

test("serving lines need a whole, explicit serving yield even on a subrecipe", () => {
  for (const yieldText of [
    "",
    "2–4 servings",
    "0 servings",
    "1.5 servings",
    "4 pieces",
    "2 cups",
    "2 cookies",
    "1000000 servings",
  ]) {
    const invalid = recipe(yieldText);
    const report = estimate([invalid], [perGram], card.id, day);
    assert.deepEqual([report.cents, report.perPiece], [null, null], yieldText);
    assert.match(report.issues[0], /serving yield/);
    assert.equal(estimate([recipe(yieldText, [line])], [perGram], card.id, day).cents, 125);
  }
  const base = { ...recipe("2 cups"), id: "base" };
  const parent = recipe("4 servings", [
    { ...portion, amount: "1 cup", ingredientId: "", recipeId: base.id },
  ]);
  const frozen = freezeCosts(
    { cards: [parent, base], quotes: [perGram], day, id: card.id, product: { variants: [] } },
    2,
  );
  assert.equal(frozen.cents, null);
  assert.match(frozen.issues[0], /serving yield/);
});
