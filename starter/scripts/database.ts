import { withDatabase } from "@sabersams/culina-db";
import { requireInstallation } from "../lib/installation.ts";
import { ImportRequired } from "./configuration.ts";
import { authorizeOwner, initializePlatform, setupTarget } from "./initialize.ts";
import { readConfiguration } from "../lib/configuration.ts";
import { checkInstallation } from "@sabersams/culina-db/installation";
import { market, product, review, evidence } from "@sabersams/culina-catalog/listings";
import { databaseUrl, ownerId, publicConfig, sampleConfig } from "../lib/config.ts";
import { connection, createStorage } from "../lib/storage.ts";

async function main() {
  const command = process.argv[2];
  const options = process.argv.slice(3);
  if (
    new Set(options).size !== options.length ||
    options.some(
      (option) =>
        command !== "upgrade" || !["--import-settings", "--bind-installation"].includes(option),
    )
  )
    throw Error("Unexpected database option");
  const runtime = databaseUrl("DATABASE_URL");
  if (command === "sample") {
    // Explicit opt-in only; never run against real business databases.
    if (process.env.ALLOW_SYNTHETIC_SEED !== "yes")
      throw Error("Set ALLOW_SYNTHETIC_SEED=yes for a disposable installation");
    const sample = sampleConfig();
    const actor = ownerId();
    const pool = connection(runtime);
    try {
      await requireInstallation(pool);
      const { settings } = await readConfiguration(pool);
      const config = publicConfig(settings);
      const { kitchen, store, prices } = createStorage(pool, config);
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
  if (!["init", "upgrade", "authorize-owner"].includes(command ?? ""))
    throw Error("Unknown operator command");
  const migration = databaseUrl("MIGRATION_DATABASE_URL");
  const target = setupTarget(runtime, migration);
  if (command === "authorize-owner") {
    const subject = ownerId();
    await withDatabase(connection(migration), (operator) =>
      withDatabase(connection(runtime), (reader) =>
        authorizeOwner(operator, reader, target, subject),
      ),
    );
    console.log("Owner authorization issued. Complete a new GitHub sign-in within 15 minutes.");
    return;
  }
  const operation =
    command === "init"
      ? { kind: "init" as const, ownerGithubId: ownerId() }
      : {
          kind: "upgrade" as const,
          importSettings: options.includes("--import-settings"),
          bind: options.includes("--bind-installation"),
        };
  await withDatabase(connection(migration), (operator) =>
    withDatabase(connection(runtime), (reader) =>
      initializePlatform(operator, reader, target, operation, (stage) =>
        console.log("Culina setup checkpoint [" + stage + "]"),
      ),
    ),
  );
}
main().then(
  () => console.log("Culina database operation completed"),
  (error: unknown) => {
    console.error(
      error instanceof ImportRequired
        ? error.message
        : "Culina database operation failed. Verify the installation ID, target, roles and migration state. Retry the same command after review.",
    );
    process.exitCode = 1;
  },
);
