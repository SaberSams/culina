import type { Session } from "./index.js";
import { history } from "./history.generated.js";

const coreRelations = [
  "manager_accounts",
  "locations",
  "culina_stock_location",
  "ingredient_catalog",
  "inventory_balances",
  "inventory_transactions",
  "suppliers",
  "supplier_ingredients",
  "ingredient_supplier_preferences",
  "purchase_orders",
  "purchase_order_items",
  "purchase_order_events",
  "purchase_receipts",
  "purchase_receipt_items",
  "active_purchase_receipts",
  "recipe_cards",
  "barcode_packages",
  "inventory_count_sessions",
  "inventory_count_scans",
  "inventory_count_manual",
  "inventory_count_applied",
];
const stores = ["catalog", "costing", "production"] as const;
export type Store = (typeof stores)[number];
// SQL prerequisites in migration order. The database package also runs without the dashboard.
const prerequisites: Record<Store, readonly Store[]> = {
  catalog: [],
  costing: [],
  production: ["catalog", "costing"],
};
export type Installation = {
  locationId: string;
  schema?: string;
  modules: readonly ("overview" | "inventory" | "purchasing" | "recipes" | Store)[];
};

/** A trusted deployment plan. Storage dependencies do not enable additional screens. */
export function installationPlan(config: Installation) {
  const { locationId, modules, schema } = config;
  const supported = ["overview", "inventory", "purchasing", "recipes", ...stores];
  if (
    Object.keys(config).some((key) => !["schema", "modules", "locationId"].includes(key)) ||
    typeof locationId !== "string" ||
    !/^[a-z][a-z0-9_-]{0,62}$/.test(locationId) ||
    !Array.isArray(modules) ||
    modules.length > supported.length ||
    new Set(modules).size !== modules.length ||
    !modules.includes("overview") ||
    [...modules].some((m) => !supported.includes(m))
  )
    throw Error("Invalid installation settings");
  // Walk backwards so each store can require earlier stores transitively.
  const needed = new Set(modules);
  for (const store of [...stores].reverse()) {
    if (!needed.has(store)) continue;
    for (const dependency of prerequisites[store]) {
      if (!stores.includes(dependency) || stores.indexOf(dependency) >= stores.indexOf(store))
        throw Error("Invalid module migration order");
      needed.add(dependency);
    }
  }
  const required = stores.filter((store) => needed.has(store));
  if (
    (required.length || schema !== undefined) &&
    (typeof schema !== "string" ||
      !/^[a-z][a-z0-9_]{0,62}$/.test(schema) ||
      schema.startsWith("pg_") ||
      ["public", "information_schema"].includes(schema))
  )
    throw Error("Invalid operations schema");
  return { locationId, schema, required };
}

type Reader = Pick<Session, "query">;

/** A failed read-only check. Keep driver failures distinct from observed installation state. */
export class InstallationError extends Error {
  readonly state: "partial" | "drifted" | "incompatible";

  constructor(state: InstallationError["state"], message: string) {
    super(message);
    this.state = state;
  }
}

export async function checkCore(session: Reader, locationId: string) {
  const { rows } = await session.query(
    "SELECT version,checksum,origin FROM public.culina_schema_migrations ORDER BY version",
  );
  for (const [i, row] of rows.entries()) {
    if (i >= history.core.length)
      throw new InstallationError("incompatible", "Unexpected Culina migration history");
    if (
      row.version !== String(i + 1).padStart(3, "0") ||
      row.checksum !== history.core[i] ||
      !["fresh", "adopt"].includes(String(row.origin)) ||
      row.origin !== rows[0]?.origin
    )
      throw new InstallationError("drifted", "Unexpected Culina migration history");
  }
  if (rows.length < history.core.length)
    throw new InstallationError("partial", "Unexpected Culina migration history");
  const absent = await session.query(
    "SELECT name FROM unnest($1::text[]) AS required(name) WHERE to_regclass('public.'||name) IS NULL",
    [coreRelations],
  );
  if (absent.rows.length) throw new InstallationError("drifted", "Missing core relations");
  const selected = await session.query(
    "SELECT 1 FROM public.culina_stock_location s JOIN public.locations l ON l.id=s.location_id WHERE l.id=$1 AND l.active",
    [locationId],
  );
  if (selected.rows.length !== 1)
    throw new InstallationError("drifted", "Inactive or mismatched primary location");
}

/** Read only. The schema is a validated identifier, never a request parameter. */
export async function installedVersions(session: Reader, schema: string) {
  const versions = { catalog: 0, costing: 0, production: 0 };
  const { rows } = await session.query(
    `SELECT module,version,checksum FROM "${schema}".culina_modules ORDER BY module,version`,
  );
  for (const row of rows) {
    const key = row.module as Store;
    if (!stores.includes(key) || versions[key] >= history[key].length)
      throw new InstallationError("incompatible", "Unexpected module migration history");
    if (row.version !== versions[key] + 1 || row.checksum !== history[key][versions[key]])
      throw new InstallationError("drifted", "Unexpected module migration history");
    versions[key]++;
  }
  for (const store of stores) {
    if (versions[store] && prerequisites[store].some((dependency) => !versions[dependency]))
      throw new InstallationError("drifted", "Missing " + store + " storage dependency");
  }
  return versions;
}
