import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { initialize, initializeModules, provision } from "@sabersams/culina-db/migrations";
import { checkInstallation } from "@sabersams/culina-db/installation";
import { configureModules } from "@sabersams/culina-ui/modules";
import { createKitchen } from "@sabersams/culina-kitchen";
import {
  listingStore,
  market,
  product,
  storefront,
  evidence,
} from "@sabersams/culina-catalog/listings";
import { priceBook } from "@sabersams/culina-costing/prices";
import { production } from "@sabersams/culina-costing/production";

const actor = "101",
  locationId = "prep",
  schema = "operations";
const labels = {
  overview: "Overview",
  inventory: "Inventory",
  purchasing: "Purchasing",
  recipes: "Recipes",
  costing: "Costing",
  production: "Production",
  catalog: "Catalog",
};
const routes = { href: (key) => "/" + key, invalidate: async () => {} };
const destination = (key) => ({ label: labels[key], href: routes.href(key) });
const form = (values) => new Map(Object.entries(values));

// Requests are serialized by the HTTP host because this adapter owns one in-memory session.
export function adapter(db) {
  const query = async (text, args = []) => {
    const result = await db.query(text, args);
    return { ...result, rowCount: result.rows.length || result.affectedRows };
  };
  const run = async (text, args) => (await query(text, args)).rows;
  const sql = (parts, ...args) =>
    run(
      parts.reduce((s, p, i) => s + "$" + i + p),
      args,
    );
  sql.query = run;
  sql.transaction = (reads) => Promise.all(reads); // Kitchen uses this API for batched reads.
  return {
    run,
    sql: () => sql,
    pool: () => ({ connect: async () => ({ query, release() {} }), async end() {} }),
  };
}
export async function install(profile, configure) {
  if (!(configure ? ["truck", "bakery", "pantry"] : ["bakery", "pantry"]).includes(profile))
    throw Error(configure ? "Choose truck or bakery" : "Choose bakery or pantry");
  const full = configure ? profile === "truck" : profile === "bakery",
    features = full ? ["inventory", "purchasing", "recipes"] : ["inventory", "recipes"];
  const legacyConfig = {
    admin: {
      name: full ? "Fern Bakery" : "Juniper Pantry",
      accent: full ? "#146452" : "#923e24",
      sidebar: full ? "#173730" : "#342839",
      roles: ["owner"],
      features,
      navigation: ["overview", ...features].map((area) => ({ area, ...destination(area) })),
    },
    extensions: full
      ? {
          costing: destination("costing"),
          production: destination("production"),
          catalog: destination("catalog"),
        }
      : {},
  };
  const db = new PGlite();
  try {
    const driver = adapter(db),
      { run } = driver;
    const categories = [configure ? (full ? "Meals" : "Bakery") : full ? "Bakery" : "Snacks"];
    const kitchen = createKitchen({ db: driver, locationId, categories });
    const listings = listingStore(run, schema, locationId),
      prices = priceBook(run, schema),
      batches = production(run, schema, [2]);
    const sizes = { 2: "Pair" };
    async function options() {
      const rows = await listings.list(),
        cards = await kitchen.listCards();
      const markets = [],
        choices = [];
      for (const { id, revision, kind, draft } of rows) {
        if (kind === "market") markets.push({ id, revision, name: draft.name, date: draft.date });
        else {
          const card = cards.find((c) => c.id === draft.product.recipeId && !c.archived);
          if (card)
            choices.push({
              id,
              revision,
              name: draft.product.name,
              cardRevision: card.revision,
              reference: card.reference,
              yield: card.body.yield,
              sizes: draft.product.variants.map(({ units, label }) => ({ units, label })),
            });
        }
      }
      return { markets, choices };
    }
    const counters = {
      overview: ["Locations", async () => 1],
      inventory: ["Ingredients", () => kitchen.listIngredients(false)],
      purchasing: ["Orders", () => kitchen.purchaseOrderList()],
      recipes: ["Recipe cards", () => kitchen.listCards()],
      costing: ["Prices", prices.history],
      production: ["Batches", batches.list],
      catalog: ["Listings", () => listings.list()],
    };
    const stock = { kitchen, stockName: "Prep stock" };
    const services = {
      overview: {
        metrics: async (key) => {
          const [label, read] = counters[key];
          const result = await read();
          return [{ label, value: Array.isArray(result) ? result.length : result }];
        },
      },
      inventory: stock,
      recipes: { kitchen, categories },
      ...(full
        ? {
            purchasing: stock,
            catalog: { kitchen, store: listings, sizes, prefix: "fern-" },
            costing: { kitchen, quotes: prices.history, recordPrice: prices.record },
            production: { store: batches, options },
          }
        : {}),
    };
    const invalidations = [];
    const invalidate = async (modules, publicChanged) => {
      invalidations.push({ modules, publicChanged });
    };
    const installation = configure
      ? configure(profile, services, invalidate)
      : (() => {
          const hostRoutes = { ...routes, invalidate };
          return {
            config: legacyConfig,
            routes: hostRoutes,
            modules: configureModules(legacyConfig, hostRoutes, services),
          };
        })();
    const { config, routes: hostRoutes, modules } = installation;
    const plan = { locationId, modules, ...(full ? { schema } : {}) };
    await initialize(db);
    await provision(db, { ownerGithubId: actor, locationId, locationName: "Prep room" });
    await initializeModules(db, plan);
    await checkInstallation(db, plan);
    const ingredient = full ? "Bread flour" : "Rolled oats",
      name = full ? "Flatbread" : "Oat bites";
    await run(
      "INSERT INTO ingredient_catalog(id,name,unit,unit_dimension,preferred_unit) VALUES ('grain',$1,'g','mass','g')",
      [ingredient],
    );
    await run(
      "INSERT INTO inventory_balances(ingredient_id,location_id,quantity) VALUES ('grain','prep',2500)",
    );
    await run("INSERT INTO recipe_cards(id,body) VALUES ('base',$1)", [
      JSON.stringify({
        name,
        category: categories[0],
        yield: "2 pieces",
        portion: "1",
        equipment: "Bowl",
        prep: "5 min",
        cook: "",
        method: "Mix",
        storage: "",
        notes: "Synthetic example",
        allergenNote: "",
        steps: ["Mix and divide into two portions."],
        lines: [
          { ingredientId: "grain", recipeId: "", label: ingredient, amount: "100 g", stage: "" },
        ],
      }),
    ]);
    await kitchen.registerBarcode(
      {
        barcode: "GRAIN-1",
        ingredient_id: "grain",
        name: "Grain bag",
        package_quantity: "1",
        package_unit: "kg",
      },
      actor,
    );
    if (full) {
      const supplier = "00000000-0000-4000-8000-000000000001";
      await kitchen.upsertSupplier(actor, supplier, {
        name: "Willow Mill",
        contact_name: "",
        phone: "",
        email: "",
        website: "",
        delivery_notes: "",
        notes: "",
      });
      await kitchen.linkSupplier(actor, supplier, "grain", "GRAIN-1");
      await prices.record(
        actor,
        form({
          id: randomUUID(),
          ingredient: "grain",
          date: "2020-01-01",
          quantity: "1",
          unit: "kg",
          dollars: "4",
          source: "Sample invoice",
        }),
      );
      const marketId = await listings.save(
        actor,
        "market",
        market(
          form({
            name: "Saturday Market",
            date: "2032-05-01",
            start: "08:00",
            end: "12:00",
            address: "Maple Square",
          }),
        ),
      );
      const productId = await listings.save(
        actor,
        "product",
        product(
          form({
            name,
            description: "Fresh pair",
            category: categories[0],
            recipe: "base",
            price2: "5",
          }),
          sizes,
          "fern-",
        ),
      );
      await batches.create(
        actor,
        form({
          id: "00000000-0000-4000-8000-000000000002",
          market: marketId,
          product: productId,
          marketRevision: "1",
          productRevision: "1",
          cardRevision: "1",
          pack2: "1",
          perBatch: "2",
          samples: "0",
        }),
      );
    }
    const scope = {
      config,
      services,
      lookup: async ({ subject }) =>
        (
          await run(
            'SELECT github_id AS "actorId",active,role FROM manager_accounts WHERE github_id=$1',
            [subject],
          )
        )[0],
      authorizeExtension: async () => full,
    };
    const host = {
      routes: hostRoutes,
      verifiedIdentity: async () => ({ provider: "github", subject: actor }),
      withInstallation: (_, work) => work(scope),
    };
    // Test-only projection from the same committed installation, not a public HTTP route.
    const publicView = async () =>
      full
        ? storefront(
            await listings.list(true),
            evidence(await kitchen.listCards(), await kitchen.listIngredients(false)),
            new Date("2032-01-01T12:00:00Z"),
            config.presentation?.timeZone,
          )
        : { products: [], markets: [] };
    return {
      host,
      modules,
      publicView,
      invalidations,
      brand: config.admin.name,
      presentation: config.presentation,
      category: categories[0],
      close: () => db.close(),
    };
  } catch (err) {
    await db.close();
    throw err;
  }
}
