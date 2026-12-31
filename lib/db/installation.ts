import type { Session } from "./index.ts";
import { history } from "./history.generated.ts";
import {
  installationPlan,
  InstallationError,
  checkCore,
  installedVersions,
  type Installation,
} from "./module-plan.ts";
export {
  installationPlan,
  InstallationError,
  type Installation,
  type Store,
} from "./module-plan.ts";
type Reader = Pick<Session, "query">;
const probes = {
  catalog: {
    table: "listings",
    columns: {
      id: "uuid",
      kind: "text",
      draft: "jsonb",
      approval: "jsonb",
      visible: "boolean",
      revision: "integer",
      updated_at: "timestamp with time zone",
      updated_by: "text",
    },
  },
  costing: {
    table: "ingredient_prices",
    columns: {
      id: "uuid",
      ingredient_id: "text",
      quantity: "numeric",
      unit: "text",
      dollars: "numeric",
      effective: "date",
      source: "text",
      sequence_no: "bigint",
      recorded_by: "text",
    },
  },
  production: {
    table: "production",
    columns: {
      id: "uuid",
      market_id: "uuid",
      product_id: "uuid",
      state: "text",
      plan: "jsonb",
      actual: "jsonb",
      result: "jsonb",
      created_by: "text",
      created_at: "timestamp with time zone",
      packed_by: "text",
      packed_at: "timestamp with time zone",
      completed_by: "text",
      completed_at: "timestamp with time zone",
    },
  },
} as const;

/** Fail before serving traffic. Only SELECT statements run with the runtime identity. */
export async function checkInstallation(session: Reader, config: Installation) {
  const { locationId, schema, required } = installationPlan(config);
  await checkCore(session, locationId);
  if (!schema || !required.length) return;
  const versions = await installedVersions(session, schema);
  for (const key of required) {
    if (versions[key] !== history[key].length)
      throw new InstallationError("partial", "Missing module migration: " + key);
    const { table, columns } = probes[key];
    // The false join produces one typed null row even on an empty installation.
    // PostgreSQL checks column access without returning any operational records.
    const fields = Object.keys(columns).map((name) => `pg_typeof(t.${name})::text AS ${name}`);
    const { rows } = await session.query(
      `SELECT ${fields.join(",")} FROM (VALUES (1)) AS probe(n)
       LEFT JOIN "${schema}".${table} AS t ON false`,
    );
    if (
      rows.length !== 1 ||
      Object.entries(columns).some(([name, type]) => rows[0]?.[name] !== type)
    )
      throw new InstallationError("incompatible", "Incompatible module storage: " + key);
  }
}
