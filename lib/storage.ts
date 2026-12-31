import { moduleActivation } from "./admin/registry.ts";
import type { PoolClient } from "./kitchen/driver.ts";
import { Pool } from "pg";
import { withDatabase, type Database } from "./db/index.ts";
import { createKitchen, type Sql, type KitchenSettings } from "./kitchen/index.ts";
import { listingStore, storefront, evidence, market, product } from "./catalog/listings.mjs";
import { priceBook } from "./costing/prices.mjs";
import { production } from "./costing/production.mjs";
import type { ModuleServices } from "./ui/modules.tsx";
import type { Lookup } from "./access.ts";
import type { publicConfig } from "./config.ts";
import { arrangeListings } from "./public-pages.ts";
type ListingRow = { id: string; revision: number } & (
  | { kind: "market"; draft: ReturnType<typeof market> }
  | { kind: "product"; draft: ReturnType<typeof product> }
);

export function connection(url: string) {
  return new Pool({
    connectionString: url,
    max: 5,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
    statement_timeout: 15000,
    options: "-c search_path=public",
  });
}
export function createStorage(
  pool: { query: PoolClient["query"]; connect(): Promise<PoolClient> },
  config: ReturnType<typeof publicConfig>,
) {
  const run = async (text: string, args: unknown[] = []) => (await pool.query(text, args)).rows;
  const sql = ((parts: TemplateStringsArray, ...args: unknown[]) =>
    run(
      parts.reduce((s, p, i) => s + "$" + i + p),
      args,
    )) as Sql;
  sql.query = run;
  // Existing Kitchen SQL contract batches independent reads; mutations lease a single client.
  sql.transaction = async <T extends Promise<Awaited<ReturnType<Sql["query"]>>>[]>(reads: [...T]) =>
    Promise.all(reads) as Promise<{ [I in keyof T]: Awaited<ReturnType<Sql["query"]>> }>;
  // Each mutation leases one connection. Only the host owns the shared pool.
  const lease = () => ({ connect: () => pool.connect(), async end() {} });
  const db: Database = {
    transaction: (work) => withDatabase(lease(), (session) => session.transaction(work)),
  };
  const driver: KitchenSettings["db"] = {
    sql: () => sql,
    pool: lease,
  };
  const kitchen = createKitchen({
    db: driver,
    locationId: config.locationId,
    categories: [config.category],
  });
  const store = listingStore(run, "operations", config.locationId);
  const prices = priceBook(run, "operations");
  const batches = production(run, "operations", Object.keys(config.sizes).map(Number));
  const stock = { kitchen, stockName: config.stockName };
  const activation = moduleActivation(config.plan.modules);
  const pages = Object.freeze(
    config.navigation.filter((page) => page === "home" || activation.publicCatalog),
  );
  const metrics = {
    overview: ["Locations", async () => 1],
    inventory: ["Ingredients", () => kitchen.listIngredients(false)],
    purchasing: ["Orders", () => kitchen.purchaseOrderList()],
    recipes: ["Recipes", () => kitchen.listCards()],
    costing: ["Prices", prices.history],
    production: ["Batches", batches.list],
    catalog: ["Listings", () => store.list()],
  } as const;
  const services: ModuleServices = {
    overview: {
      metrics: async (key) => {
        if (!activation.enabled(key)) throw Error("Unavailable metric");
        const [label, read] = metrics[key];
        const data = await read();
        return [{ label, value: Array.isArray(data) ? data.length : data }];
      },
    },
    inventory: stock,
    purchasing: stock,
    recipes: { kitchen, categories: [config.category] },
    costing: { kitchen, quotes: prices.history, recordPrice: prices.record },
    catalog: { store, kitchen, sizes: config.sizes, prefix: "food-" },
    production: {
      store: batches,
      options: async () => {
        const rows: ListingRow[] = await store.list();
        const cards = await kitchen.listCards();
        return {
          markets: rows.flatMap((row) =>
            row.kind === "market"
              ? [{ id: row.id, revision: row.revision, name: row.draft.name, date: row.draft.date }]
              : [],
          ),
          choices: rows.flatMap((row) => {
            if (row.kind !== "product") return [];
            const card = cards.find((c) => c.id === row.draft.product.recipeId && !c.archived);
            if (!card) return [];
            return [
              {
                id: row.id,
                revision: row.revision,
                name: row.draft.product.name,
                cardRevision: card.revision,
                reference: card.reference,
                yield: card.body.yield,
                sizes: row.draft.product.variants.map(
                  ({ units, label }: { units: number; label: string }) => ({ units, label }),
                ),
              },
            ];
          }),
        };
      },
    },
  };
  const lookup: Lookup = async ({ provider, subject }) => {
    if (provider !== "account") return null;
    const [row] = await run(
      'SELECT github_id AS "actorId", active, role FROM manager_accounts WHERE github_id=$1',
      [subject],
    );
    return row ? { active: row.active === true, role: row.role, actorId: row.actorId } : null;
  };
  return {
    config,
    db,
    pool,
    run,
    kitchen,
    store,
    prices,
    services,
    lookup,
    pages,
    async publicView(page?: "menu" | "schedule") {
      const menu = pages.includes("menu") && (page === undefined || page === "menu");
      const schedule = pages.includes("schedule") && (page === undefined || page === "schedule");
      if (!menu && !schedule) return { products: [], markets: [] };
      const rows: ListingRow[] = await store.list(true);
      const visible = rows.filter((row) => (row.kind === "product" ? menu : schedule));
      const source = visible.some((row) => row.kind === "product")
        ? evidence(await kitchen.listCards(), await kitchen.listIngredients(false))
        : { cards: [], stock: [] };
      return arrangeListings(
        storefront(visible, source, new Date(), config.timeZone),
        config.listings,
      );
    },
  };
}
