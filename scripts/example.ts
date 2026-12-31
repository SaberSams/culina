// Only the in-memory database created below can ever receive this fixture.
// The build never consults deployment credentials or connects to Postgres.
import { PGlite } from "@electric-sql/pglite";
import { mkdir, writeFile } from "node:fs/promises";
import { initialize, provision, initializeModules } from "../lib/db/migrations.ts";
import { publicConfig } from "../lib/config.ts";
import { bakery, examplePool } from "../lib/example.ts";
import { createStorage } from "../lib/storage.ts";
import { market, product, review, evidence } from "../lib/catalog/listings.mjs";

const db = await PGlite.create();
try {
  const config = publicConfig(bakery(), "https://example.invalid");
  const actor = "1";
  await initialize(db);
  await provision(db, {
    ownerActorId: actor,
    locationId: config.locationId,
    locationName: config.stockName,
  });
  await initializeModules(db, config.plan);
  const { kitchen, store, prices } = createStorage(examplePool(db), config);
  const fields = (values: Record<string, string>) => new Map(Object.entries(values));
  const ingredients = [
    ["flour", "Bread flour", 5000, 3],
    ["butter", "Unsalted butter", 1200, 11],
    ["sugar", "Brown sugar", 2600, 5],
    ["chips", "Dark chocolate chips", 2100, 18],
    ["oats", "Rolled oats", 1800, 4],
    ["raisins", "Raisins", 900, 9],
  ] as const;
  const day = new Date();
  for (const [id, name, stock, dollars] of ingredients) {
    await db.query(
      "INSERT INTO ingredient_catalog(id,name,unit,unit_dimension,preferred_unit) VALUES ($1,$2,'g','mass','g')",
      [id, name],
    );
    await db.query(
      "INSERT INTO inventory_balances(ingredient_id,location_id,quantity) VALUES ($1,$2,$3)",
      [id, config.locationId, stock],
    );
    await prices.record(
      actor,
      fields({
        id: crypto.randomUUID(),
        ingredient: id,
        date: "2020-01-01",
        quantity: "1",
        unit: "kg",
        dollars: String(dollars),
        source: "Sample invoice",
      }),
    );
  }
  for (const [id, name, description, extras] of [
    [
      "chocolate",
      "Dark chocolate chunk",
      "Brown sugar dough with dark chocolate chunks.",
      ["chips"],
    ],
    [
      "oatmeal",
      "Oatmeal raisin",
      "Rolled oats, plump raisins and crisp edges.",
      ["oats", "raisins"],
    ],
  ] as const) {
    const lines = ingredients
      .filter(([key]) => ["flour", "butter", "sugar", ...extras].includes(key))
      .map(([ingredientId, label]) => ({
        ingredientId,
        recipeId: "",
        label,
        amount: ingredientId === "flour" ? "240 g" : "120 g",
        stage: "",
      }));
    await db.query("INSERT INTO recipe_cards(id,body) VALUES ($1,$2)", [
      id,
      JSON.stringify({
        name,
        category: config.category,
        yield: "12 cookies",
        portion: "1",
        equipment: "Mixer, tray",
        prep: "15 min",
        cook: "12 min",
        method: "Bake",
        storage: "Airtight container",
        notes: "Fictional recipe for exploring Culina.",
        allergenNote: "",
        steps: [
          "Cream the butter and sugar.",
          "Fold in the remaining ingredients.",
          "Portion the dough and bake.",
        ],
        lines,
      }),
    ]);
    const draft = product(
      fields({
        name,
        description,
        category: config.category,
        recipe: id,
        price1: "4",
        price2: "7",
      }),
      config.sizes,
      "food-",
    );
    const key = await store.save(actor, "product", draft);
    await store.change(
      actor,
      key,
      1,
      review(draft, evidence(await kitchen.listCards(), await kitchen.listIngredients(false))),
    );
  }
  day.setUTCDate(day.getUTCDate() + 6 - day.getUTCDay() + 7);
  for (const name of ["Orchard Farmers Market", "Willow Street Market"]) {
    const event = market(
      fields({
        name,
        address: "15 Market Square, Orchard Lane",
        date: day.toISOString().slice(0, 10),
        start: "08:00",
        end: "13:00",
      }),
    );
    const id = await store.save(actor, "market", event);
    await store.change(actor, id, 1, { reviewed: true });
    day.setUTCDate(day.getUTCDate() + 7);
  }
  await mkdir(".sample", { recursive: true });
  const snapshot = await db.dumpDataDir("gzip");
  await writeFile(".sample/bakery.tar.gz", new Uint8Array(await snapshot.arrayBuffer()));
} finally {
  await db.close();
}
