import { test } from "node:test";
import assert from "node:assert/strict";
import { approve, publish, reviewStatement } from "@sabersams/culina-catalog";
const product = {
  id: "chocolate-cookie",
  recipeId: "private-cookie",
  name: "Chocolate cookie",
  category: "Cookies",
  description: "Chocolate chips and sea salt",
  badges: ["New"],
  photo: "/products/chocolate.webp",
  method: "private-method",
  cost: 98765,
  variants: [
    {
      id: "single",
      label: "Single",
      units: 1,
      priceCents: 350,
      available: true,
      margin: "private-margin",
    },
    { id: "box", label: "Six pack", units: 6, priceCents: 1800, available: false },
  ],
};
const approval = approve(product);
const record = { visible: true, product, approval };
const evidence = {
  cards: [
    {
      id: product.recipeId,
      revision: 1,
      archived: false,
      body: { lines: [{ recipeId: "base", ingredientId: "" }] },
    },
    {
      id: "base",
      revision: 1,
      archived: false,
      body: { lines: [{ ingredientId: "flour", recipeId: "" }] },
    },
  ],
  stock: [
    {
      id: "flour",
      revision: 2,
      archived: false,
      allergens_verified: true,
      labelVersion: "supplier-lot-42",
    },
  ],
};
test("one private recipe produces only explicitly reviewed customer fields", () => {
  const [listing] = publish([record]);
  assert.deepEqual(
    listing.variants.map((v) => [v.units, v.priceCents, v.available]),
    [
      [1, 350, true],
      [6, 1800, false],
    ],
  );
  assert.doesNotMatch(
    JSON.stringify(listing),
    /private-|98765|recipeId|margin|digest|method|labelVersion/,
  );
  assert.deepEqual(
    publish([
      { ...record, approval: null },
      { ...record, visible: false },
      { ...record, visible: "true" },
    ]),
    [],
  );
  assert.throws(() => publish([record, record]), /Duplicate/);
});
test("changes require approval and invalid prices, IDs and private photo routes fail", () => {
  for (const patch of [
    { recipeId: "other" },
    { description: "New copy" },
    { variants: [{ ...product.variants[0], priceCents: null }] },
    { variants: [{ ...product.variants[0], available: false }] },
  ]) {
    assert.deepEqual(publish([{ ...record, product: { ...product, ...patch } }]), []);
  }
  for (const patch of [
    { photo: "/admin/recipes/photo?id=M01" },
    { photo: "/products/../private.jpg" },
    { variants: [] },
    { variants: [product.variants[0], product.variants[0]] },
    { badges: [{ cost: 3 }] },
    { name: { cost: 3 } },
    ...[{ units: 0 }, { priceCents: -1 }, { priceCents: 2.25 }, { available: 1 }].map((v) => ({
      variants: [{ ...product.variants[0], ...v }],
    })),
  ]) {
    assert.throws(() => approve({ ...product, ...patch }));
  }
});
test("claims are individually reviewed and stale or incomplete nested evidence suspends them", () => {
  let reviewed = approval;
  const statements = [
    { kind: "ingredients", text: "Wheat flour" },
    { kind: "crossContact", text: "Shared equipment" },
    { kind: "dietary", text: "Reviewed example" },
  ];
  for (const s of statements) reviewed = reviewStatement(product, reviewed, s, evidence);
  const read = (source, review = reviewed) =>
    publish([{ ...record, approval: review }], source)[0].statements;
  assert.deepEqual(read(evidence), statements);
  assert.deepEqual(read(undefined), []);
  assert.deepEqual(read(evidence, approval), []);
  const tampered = structuredClone(reviewed);
  tampered.statements[2].text = "Changed claim";
  assert.deepEqual(read(evidence, tampered), statements.slice(0, 2));
  for (const mutate of [
    (e) => e.cards.pop(),
    (e) => e.cards[1].revision++,
    (e) => (e.cards[1].archived = true),
    (e) => (e.cards[1].body.lines[0] = { recipeId: "base", ingredientId: "" }),
    (e) => (e.stock[0].labelVersion = "different"),
    (e) => e.stock[0].revision++,
    (e) => (e.stock[0].allergens_verified = false),
    (e) => e.stock.pop(),
  ]) {
    const changed = structuredClone(evidence);
    mutate(changed);
    assert.deepEqual(read(changed), []);
  }
});
