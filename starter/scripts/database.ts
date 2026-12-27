import { withDatabase } from "@sabersams/culina-db";
import { initialize, provision, initializeModules } from "@sabersams/culina-db/migrations";
import { checkInstallation } from "@sabersams/culina-db/installation";
import { market, product, review, evidence } from "@sabersams/culina-catalog/listings";
import { databaseUrl, ownerId, publicConfig, sampleConfig, authConfig } from "../lib/config.ts";
import { connection, createStorage } from "../lib/storage.ts";

async function main() {
  const command = process.argv[2];
  const config = publicConfig();
  const runtime = databaseUrl("DATABASE_URL");
  if (command === "check") {
    authConfig();
    const pool = connection(runtime);
    try {
      await checkInstallation(pool, config.plan);
    } finally {
      await pool.end();
    }
    return;
  }
  if (command === "sample") {
    // Explicit opt-in only; never run against real business databases.
    if (process.env.ALLOW_SYNTHETIC_SEED !== "yes")
      throw Error("Set ALLOW_SYNTHETIC_SEED=yes for a disposable installation");
    const sample = sampleConfig();
    const actor = ownerId();
    const pool = connection(runtime);
    const { kitchen, store, prices } = createStorage(pool, config);
    try {
      await checkInstallation(pool, config.plan);
      if (!(await store.owner(actor))) throw Error("Sample owner not active");
      if (
        (await kitchen.listIngredients(true)).length ||
        (await kitchen.listCards()).length ||
        (await store.list()).length
      )
        throw Error("Sample seed requires empty ingredient, recipe and catalog tables");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          "INSERT INTO ingredient_catalog(id,name,unit,unit_dimension,preferred_unit) VALUES ('sample-grain',$1,'g','mass','g')",
          [sample.ingredient],
        );
        await client.query(
          "INSERT INTO inventory_balances(ingredient_id,location_id,quantity) VALUES ('sample-grain',$1,2500)",
          [config.locationId],
        );
        await client.query("INSERT INTO recipe_cards(id,body) VALUES ('sample-recipe',$1)", [
          JSON.stringify({
            name: sample.product,
            category: config.category,
            yield: "2 pieces",
            portion: "1",
            equipment: "Bowl",
            prep: "5 min",
            cook: "",
            method: "Mix",
            storage: "",
            notes: "Synthetic recipe for testing",
            allergenNote: "",
            steps: ["Mix and divide into two portions."],
            lines: [
              {
                ingredientId: "sample-grain",
                recipeId: "",
                label: sample.ingredient,
                amount: "100 g",
                stage: "",
              },
            ],
          }),
        ]);
        await client.query("COMMIT");
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } finally {
          client.release(true);
        }
        throw error;
      }
      // The operator works on an empty disposable database; use the domain listing API
      // and approval projection rather than marking a draft visible with direct SQL.
      client.release();
      const form = (values: Record<string, string>) => new Map(Object.entries(values));
      const event = market(
        form({
          name: sample.market,
          date: sample.date,
          start: "08:00",
          end: "12:00",
          address: "Fictional Market Square",
        }),
      );
      const eventId = await store.save(actor, "market", event);
      await store.change(actor, eventId, 1, { reviewed: true });
      const draft = product(
        form({
          name: sample.product,
          description: "A fictional sample menu item.",
          category: config.category,
          recipe: "sample-recipe",
          price1: "4",
          price2: "7",
        }),
        config.sizes,
        "food-",
      );
      const id = await store.save(actor, "product", draft);
      const approved = review(
        draft,
        evidence(await kitchen.listCards(), await kitchen.listIngredients(false)),
      );
      await store.change(actor, id, 1, approved);
      await prices.record(
        actor,
        form({
          id: crypto.randomUUID(),
          ingredient: "sample-grain",
          date: "2020-01-01",
          quantity: "1",
          unit: "kg",
          dollars: "4",
          source: "Synthetic invoice",
        }),
      );
      // Do not expose the seed or credentials in output.
    } finally {
      await pool.end();
    }
    return;
  }
  if (command !== "init" && command !== "upgrade")
    throw Error("Choose init, upgrade, sample or check");
  const migration = databaseUrl("MIGRATION_DATABASE_URL");
  const a = new URL(runtime),
    b = new URL(migration);
  if (a.username === b.username || a.pathname !== b.pathname)
    throw Error("Migration and runtime roles must differ and target the same database name");
  await withDatabase(connection(migration), async (db) => {
    const runtimeRole = decodeURIComponent(a.username);
    await initialize(db, { kind: "fresh", runtimeRole });
    if (command === "init")
      await provision(db, {
        ownerGithubId: ownerId(),
        locationId: config.locationId,
        locationName: config.stockName,
      });
    await initializeModules(db, config.plan);
    // Optional modules are host-owned ACLs. Role name has already passed the core installer validation.
    const role = '"' + runtimeRole + '"';
    await db.transaction(async (tx) => {
      await tx.exec(`GRANT USAGE ON SCHEMA operations TO ${role};
        GRANT SELECT ON operations.culina_modules,operations.listings,operations.ingredient_prices,operations.production TO ${role};
        GRANT INSERT,UPDATE ON operations.listings,operations.production TO ${role};
        GRANT INSERT ON operations.ingredient_prices TO ${role};
        GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA operations TO ${role}`);
    });
  });
}
main().then(
  () => console.log("Culina database operation completed"),
  () => {
    console.error(
      "Culina database operation failed. Verify configuration, permissions and migration state locally.",
    );
    process.exitCode = 1;
  },
);
