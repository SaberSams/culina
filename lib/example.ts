import type { PGlite } from "@electric-sql/pglite";
import type { PoolClient } from "./kitchen/driver.ts";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { upgradeBusinessSettings, applyStorefrontPreset } from "./business-settings.ts";
import { publicConfig } from "./config.ts";
import { createStorage } from "./storage.ts";

export function bakery() {
  return applyStorefrontPreset(
    upgradeBusinessSettings({
      schemaVersion: 0,
      name: "Orchard Lane Bakery",
      category: "Cookies",
      timeZone: "America/Los_Angeles",
      locationId: "bakery",
      stockName: "Bakery kitchen",
      accent: "#88394c",
      description:
        "Small-batch cookies and Saturday market pickups. Explore a fictional bakery with example recipes, stock and prices.",
    }),
    "bakery",
  );
}

// This single connection is never a shared writable store for visitors.
export function examplePool(db: PGlite) {
  const query: PoolClient["query"] = async (sql, values) => {
    const result = await db.query<Record<string, unknown>>(sql, values);
    return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
  };
  return {
    query,
    async connect(): Promise<PoolClient> {
      throw Error("The example is read-only");
    },
  };
}
export async function openExample() {
  const { PGlite } = await import("@electric-sql/pglite");
  const bytes = await readFile(join(process.cwd(), ".sample", "bakery.tar.gz"));
  const db = await PGlite.create({ loadDataDir: new Blob([Uint8Array.from(bytes)]) });
  await db.exec("SET default_transaction_read_only = on");
  const pool = examplePool(db);
  const store = createStorage(pool, publicConfig(bakery(), "https://example.invalid"));
  return {
    ...store,
    lookup: async ({ provider, subject }: import("./access.ts").Identity) =>
      provider === "example" && subject === "1"
        ? { role: "owner" as const, active: true, actorId: "1" }
        : null,
    close: () => db.close(),
  };
}
