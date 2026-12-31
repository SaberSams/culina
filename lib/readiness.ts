import { withDatabase, type Session } from "./db/index.ts";
import { checkInstallation, InstallationError } from "./db/installation.ts";
import { moduleStores } from "./admin/registry.ts";
import { modules } from "./business-settings.ts";
import { authConfig, databaseUrl } from "./config.ts";
import {
  configurationHistory,
  InvalidConfiguration,
  readConfiguration,
  storagePlan,
} from "./configuration.ts";
import { developmentAccent, hosted, requireProduction } from "./environment.ts";
import { endpoint, runtimeBinding, installationState } from "./installation.ts";
import { runtimeAccess } from "./runtime-access.ts";

// Operator output only. Never interpolate a driver error, deployment value or database row.
export const guidance = {
  deployment:
    "Use production deployment metadata or a local runtime. Remove operator and seed settings.",
  configuration:
    "Check the canonical origin, Neon Auth URL, cookie secret and runtime database URL.",
  unavailable: "Check connectivity, TLS and database availability, then retry.",
  target: "Stop and verify the database, login and original installation binding.",
  permissions: "Check the dedicated runtime login, role memberships and grants with the operator.",
  empty: "Verify the intended empty database and initial owner before operator setup.",
  partial: "Review the backup and last completed setup or upgrade step before continuing.",
  drifted:
    "Hold traffic and reconcile installation history and saved settings with a verified backup.",
  incompatible: "Hold traffic and verify the application version and database compatibility.",
  claim:
    "Keep traffic paused. Authorize the initial owner from the operator shell and verify the existing installation before switching sign-in.",
  owner: "Verify active owner access through the trusted operator before serving traffic.",
  ready: "Installation checks passed. Verify sign-in and public pages before serving traffic.",
} as const;
type State = keyof typeof guidance;
type Reader = Pick<Session, "query">;
type Connect = (url: string) => Parameters<typeof withDatabase>[0];

export async function runtimeIdentity(
  tx: Reader,
  database: string,
  login: string,
): Promise<"valid" | "target" | "permissions"> {
  const identity = await tx.query(
    `SELECT current_database()::text=$1 AND session_user::text=$2 AND current_user=session_user AS bound,
        current_setting('transaction_read_only')='on'
        AND r.rolcanlogin AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolbypassrls OR r.rolreplication)
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member=r.oid)
        AND NOT has_database_privilege(current_database(),'CREATE')
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_database WHERE datname=current_database() AND datdba=r.oid)
        AND NOT EXISTS (
          SELECT FROM pg_catalog.pg_namespace n
          WHERE n.nspname IN ('public','operations','culina_config','culina_setup')
            AND (n.nspowner=r.oid OR has_schema_privilege(n.oid,'CREATE')
              OR EXISTS (SELECT FROM pg_catalog.pg_class WHERE relnamespace=n.oid AND relowner=r.oid)
              OR EXISTS (SELECT FROM pg_catalog.pg_proc WHERE pronamespace=n.oid AND proowner=r.oid))
        ) AS restricted
     FROM pg_catalog.pg_roles r WHERE r.rolname=current_user`,
    [database, login],
  );
  const role = identity.rows[0];
  if (role?.bound !== true) return "target";
  if (role.restricted !== true) return "permissions";

  return "valid";
}

export async function inspectStorage(
  tx: Reader,
  expected: string | undefined,
  verifying = false,
  expectedIssuer = authConfig().baseUrl,
): Promise<State> {
  // Inspect catalog markers first. Unrelated tables must never prompt a fresh install.
  const layout = await tx.query(
    `SELECT count(*)=0 AS empty,
        bool_or(n.nspname='culina_setup') AS managed,
        count(*) FILTER (WHERE (n.nspname,c.relname) IN (
          ('public','culina_schema_migrations'), ('operations','culina_modules'),
          ('culina_config','schema_migrations')) AND c.relkind='r') AS ledgers,
        bool_or(n.nspname IN ('operations','culina_config') OR
                (n.nspname='public' AND c.relname IN ('culina_schema_migrations','culina_stock_location'))) AS recognized
     FROM pg_catalog.pg_namespace n
     LEFT JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relkind IN ('r','p','v','m','f','S')
     WHERE n.nspname <> 'information_schema' AND left(n.nspname,3)<>'pg_'
       AND (c.oid IS NOT NULL OR n.nspname IN ('operations','culina_config'))`,
  );
  const schema = layout.rows[0];
  if (schema?.empty === true) return "empty";
  // During final verification the locked operator has checked the pending checkpoint.
  let claiming = false;
  if (schema?.managed === true || expected) {
    const state = await installationState(tx, expected, verifying);
    claiming = state === "claim";
    if (state === "target" || state === "partial") return state;
    if (state === "installed" && !verifying) return "partial";
  }
  if (schema?.recognized !== true) return "incompatible";
  if (Number(schema.ledgers) !== 3) return "partial";

  const ledger = await tx.query(
    "SELECT version,name,checksum FROM culina_config.schema_migrations ORDER BY version",
  );
  for (const [i, row] of ledger.rows.entries()) {
    const expected = configurationHistory[i];
    if (!expected) return "incompatible";
    if (row.version !== expected[0] || row.name !== expected[1] || row.checksum !== expected[2])
      return "drifted";
  }
  if (ledger.rows.length < configurationHistory.length) return "partial";

  // The original stock binding survives edits to the profile and the set of owners.
  const binding = await tx.query(
    `SELECT a.snapshot->'schemaVersion' AS version,
        a.snapshot->>'primaryLocationId'=initial.snapshot->>'primaryLocationId' AS original,
        EXISTS (SELECT FROM public.manager_accounts) AS populated,
        EXISTS (SELECT FROM public.manager_accounts a JOIN culina_config.neon_accounts n ON a.github_id=n.actor_id WHERE a.active AND a.role='owner' AND n.issuer=$1) AS owned
     FROM culina_config.business_settings b
     JOIN culina_config.configuration_audit a ON a.revision=b.revision
     JOIN culina_config.configuration_audit initial ON initial.revision=1 WHERE b.singleton`,
    [expectedIssuer],
  );
  const saved = binding.rows[0];
  if (!saved || saved.version == null || saved.original == null) return "drifted";
  if (saved.version !== 1) return "incompatible";
  if (saved.original !== true) return "target";
  const { settings } = await readConfiguration(tx);
  const plan = storagePlan(settings);
  // The setup commands keep every store, including those behind disabled screens.
  await checkInstallation(tx, { ...plan, modules: ["overview", ...moduleStores(modules)] });
  if (!(await runtimeAccess(tx, { managed: schema.managed === true }))) return "permissions";
  if (claiming) return saved.populated === false ? "claim" : "drifted";
  return saved.owned === true ? "ready" : "owner";
}

function failure(error: unknown): State {
  if (error instanceof InstallationError) return error.state;
  if (error instanceof InvalidConfiguration) return "drifted";
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  switch (code) {
    case "42501":
    case "28000":
    case "28P01":
      return "permissions";
    case "42P01":
    case "3F000":
      return "drifted";
    case "42883":
    case "42703":
    case "42804":
      return "incompatible";
    default:
      return "unavailable";
  }
}

/** Trusted CLI only. Use one disposable lease and one consistent, read-only snapshot. */
export async function readiness(connect: Connect): Promise<State> {
  try {
    if (hosted()) requireProduction();
    if (
      process.env.MIGRATION_DATABASE_URL ||
      process.env.OWNER_NEON_ID ||
      process.env.ALLOW_SYNTHETIC_SEED
    )
      return "deployment";
  } catch {
    return "deployment";
  }

  let runtime: string, database: string, login: string, expected: string | undefined;
  try {
    authConfig();
    developmentAccent();
    runtime = databaseUrl("DATABASE_URL");
    ({ database, login } = endpoint(runtime));
    expected = runtimeBinding();
  } catch {
    return "configuration";
  }

  try {
    return await withDatabase(connect(runtime), (db) =>
      db.transaction(async (tx) => {
        await tx.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
        const identity = await runtimeIdentity(tx, database, login);
        return identity === "valid" ? inspectStorage(tx, expected) : identity;
      }),
    );
  } catch (error) {
    return failure(error);
  }
}
