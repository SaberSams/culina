import { createHash, randomUUID } from "node:crypto";
import type { Database, Session } from "./index.js";
import { history } from "./history.generated.js";
import {
  installationPlan,
  checkCore,
  installedVersions,
  type Installation,
  type Store,
} from "./module-plan.js";
import {
  catalog,
  costing,
  production,
  baseline,
  migration,
  quantityMigration,
  countMigration,
  structure,
} from "./sql.generated.js";

const migrations = [
  { version: "001", checksum: history.core[0], sql: migration },
  { version: "002", checksum: history.core[1], sql: quantityMigration },
  { version: "003", checksum: history.core[2], sql: countMigration },
];
const lock = async (tx: Session) => {
  await tx.exec(
    "SET LOCAL search_path = public, pg_temp; SELECT pg_advisory_xact_lock(1129663561, 1)",
  );
};

async function replayCore(tx: Session) {
  await tx.exec(baseline);
  for (const entry of migrations) await tx.exec(entry.sql);
}
// The optional fresh-host role policy is applied identically to installed and replayed
// core relations. All additional ACL drift is still compared, not ignored.
async function grantCoreRuntime(tx: Session, role: string) {
  const read = [
    "manager_accounts",
    "locations",
    "culina_stock_location",
    "ingredient_catalog",
    "inventory_balances",
    "inventory_transactions",
    "barcode_packages",
    "inventory_count_sessions",
    "inventory_count_scans",
    "inventory_count_manual",
    "inventory_count_applied",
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
  ];
  const edit = [
    "ingredient_catalog",
    "inventory_balances",
    "barcode_packages",
    "inventory_count_sessions",
    "inventory_count_scans",
    "inventory_count_manual",
    "suppliers",
    "supplier_ingredients",
    "ingredient_supplier_preferences",
    "purchase_orders",
    "purchase_order_items",
    "recipe_cards",
  ];
  await tx.exec(`GRANT SELECT ON ${read.join(",")} TO ${role};
    GRANT INSERT, UPDATE ON ${edit.join(",")} TO ${role};
    GRANT INSERT ON inventory_transactions,inventory_count_applied,purchase_order_events,purchase_receipts,purchase_receipt_items TO ${role};
    GRANT DELETE ON purchase_order_items,ingredient_supplier_preferences TO ${role};
    GRANT UPDATE(created_at) ON manager_accounts TO ${role};
    GRANT UPDATE(singleton) ON culina_stock_location TO ${role}`);
  // PostgreSQL row locks require UPDATE on a column. Neither permitted column
  // authorizes changes to identity, role, active status or the stock location.
}

async function verifyStructure(
  tx: Session,
  replayModules?: () => Promise<void>,
  runtimeRole?: string,
) {
  const includeCoreGrants = !replayModules;
  const actual = (await tx.query(structure, [includeCoreGrants])).rows;
  const scratch = "culina_check_" + randomUUID().replaceAll("-", "");
  await tx.exec("SAVEPOINT check_schema");
  await tx.exec("CREATE SCHEMA " + scratch + "; SET LOCAL search_path = " + scratch + ", pg_temp");
  if (replayModules) await replayModules();
  else {
    await replayCore(tx);
    if (runtimeRole) await grantCoreRuntime(tx, runtimeRole);
  }
  const expected = (await tx.query(structure, [includeCoreGrants])).rows;
  await tx.exec("ROLLBACK TO SAVEPOINT check_schema; RELEASE SAVEPOINT check_schema");
  if (
    actual.length !== expected.length ||
    actual.some((row, i) => row.signature !== expected[i]?.signature)
  )
    throw new Error(
      "Culina schema drift: " +
        (actual.find((row) => !expected.some((e) => e.signature === row.signature))?.signature ??
          "missing object"),
    );
}

export type Setup =
  | { kind: "fresh"; runtimeRole?: string }
  | { kind: "adopt"; locationId: string; prepare: (tx: Session) => Promise<void> };

/** The host verifies its own legacy ledger and removes superseded constraints in prepare. */
export async function initialize(db: Database, setup: Setup = { kind: "fresh" }) {
  return db.transaction(async (tx) => {
    await lock(tx);
    await tx.exec(`CREATE TABLE IF NOT EXISTS culina_schema_migrations (
 version text PRIMARY KEY, checksum text NOT NULL, origin text NOT NULL,
 applied_at timestamptz NOT NULL DEFAULT now())`);
    const { rows } = await tx.query(
      "SELECT version, checksum, origin FROM culina_schema_migrations ORDER BY version",
    );
    if (rows.length) {
      if (
        rows.some(
          (row, i) =>
            row.version !== migrations[i]?.version ||
            row.checksum !== migrations[i]?.checksum ||
            row.origin !== setup.kind,
        )
      )
        throw new Error("Unexpected Culina migration history");
    } else {
      if (setup.kind === "fresh") {
        const { rows: existing } = await tx.query(
          "SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v') AND relname <> 'culina_schema_migrations' LIMIT 1",
        );
        if (existing.length) throw new Error("Fresh installation requires an empty schema");
        await tx.exec(baseline);
      } else if (setup.kind === "adopt") await setup.prepare(tx);
      else throw new Error("Invalid setup mode");
    }
    for (const entry of migrations.slice(rows.length)) {
      await tx.exec(entry.sql);
      if (entry.version === "001" && setup.kind === "adopt")
        await tx.query("INSERT INTO culina_stock_location(location_id) VALUES ($1)", [
          setup.locationId,
        ]);
      await tx.query(
        "INSERT INTO culina_schema_migrations(version,checksum,origin) VALUES ($1,$2,$3)",
        [entry.version, entry.checksum, setup.kind],
      );
    }
    let runtimeRole: string | undefined;
    if (setup.kind === "fresh" && setup.runtimeRole !== undefined) {
      const name = setup.runtimeRole;
      if (!/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/.test(name)) throw Error("Invalid runtime role");
      const { rows: roles } = await tx.query(
        `SELECT 1 FROM pg_roles WHERE rolname=$1 AND rolcanlogin AND NOT rolsuper
          AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolbypassrls AND NOT rolreplication
          AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=pg_roles.oid)
          AND rolname<>current_user AND NOT pg_has_role(rolname,current_user,'MEMBER')`,
        [name],
      );
      if (roles.length !== 1) throw Error("Expected separate restricted runtime role");
      runtimeRole = '"' + name + '"';
      await grantCoreRuntime(tx, runtimeRole);
    }
    await verifyStructure(tx, undefined, runtimeRole);
    if (runtimeRole)
      await tx.exec(`GRANT USAGE ON SCHEMA public TO ${runtimeRole};
      GRANT SELECT ON culina_schema_migrations TO ${runtimeRole};
      GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO ${runtimeRole}`);
    if (setup.kind === "adopt") {
      const selected = await tx.query("SELECT 1 FROM culina_stock_location WHERE location_id=$1", [
        setup.locationId,
      ]);
      if (!selected.rows.length) throw new Error("Primary location mismatch");
    }
    return rows.length === migrations.length ? "unchanged" : rows.length ? "upgraded" : "installed";
  });
}

export interface Provisioning {
  ownerGithubId: string;
  /** Reserve stock only. The platform completes the first membership after verification. */
  deferOwner?: boolean;
  locationId: string;
  locationName: string;
}
/** Operator-only bootstrap. Never allow a retry to add another owner or reactivate one. */
export async function provision(db: Database, config: Provisioning) {
  const { ownerGithubId, locationId, locationName } = config;
  if (
    (config.deferOwner !== undefined && typeof config.deferOwner !== "boolean") ||
    typeof ownerGithubId !== "string" ||
    !/^\d+$/.test(ownerGithubId) ||
    typeof locationId !== "string" ||
    !/^[a-z][a-z0-9_-]{0,62}$/.test(locationId) ||
    typeof locationName !== "string" ||
    !locationName.trim()
  )
    throw new Error("Invalid bootstrap settings");
  return db.transaction(async (tx) => {
    await lock(tx);
    const history = await tx.query("SELECT * FROM culina_schema_migrations ORDER BY version");
    if (
      history.rows.length !== migrations.length ||
      history.rows.some(
        (row, i) =>
          row.origin !== "fresh" ||
          row.version !== migrations[i]?.version ||
          row.checksum !== migrations[i]?.checksum,
      )
    )
      throw new Error("Expected fresh Culina database");
    const existing = await tx.query(
      "SELECT 1 FROM manager_accounts UNION ALL SELECT 1 FROM locations LIMIT 1",
    );
    if (existing.rows.length) {
      if (config.deferOwner) throw new Error("Conflicting bootstrap settings");
      const result = await tx.query(
        `SELECT 1 FROM manager_accounts a CROSS JOIN culina_stock_location l
 WHERE a.github_id=$1 AND a.role='owner' AND a.active AND l.location_id=$2`,
        [ownerGithubId, locationId],
      );
      if (!result.rows.length) throw new Error("Conflicting bootstrap settings");
      return "unchanged";
    }
    await tx.query("INSERT INTO locations(id,name) VALUES ($1,$2)", [
      locationId,
      locationName.trim(),
    ]);
    await tx.query("INSERT INTO culina_stock_location(location_id) VALUES ($1)", [locationId]);
    if (!config.deferOwner)
      await tx.query("INSERT INTO manager_accounts(github_id,role) VALUES ($1,'owner')", [
        ownerGithubId,
      ]);
    return "created";
  });
}

export interface MigrationSource {
  name: string;
  sql: string;
}
export function migrationManifest(sources: readonly MigrationSource[]) {
  if (!sources.length) throw Error("Empty migration manifest");
  return sources.map(({ name, sql }, i) => {
    const version = String(i + 1).padStart(3, "0");
    if (!/^\d{3}_[a-z0-9_-]+\.sql$/.test(name) || !name.startsWith(version + "_") || !sql.trim())
      throw Error("Invalid migration at " + version);
    const checksum = createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
    return { version, name, sql, checksum };
  });
}

/** Only trusted, transaction-safe SQL. The caller supplies the original installation lock. */
export async function migrateApplication(
  db: Database,
  options: {
    schema: string;
    lockKey: readonly [number, number];
    sources: readonly MigrationSource[];
    dryRun?: boolean;
    seed?: (tx: Session) => Promise<void>;
  },
) {
  const { schema, lockKey, dryRun, seed } = options;
  if (
    !/^[a-z][a-z0-9_]{0,62}$/.test(schema) ||
    schema.startsWith("pg_") ||
    schema === "information_schema"
  )
    throw Error("Invalid application schema");
  const manifest = migrationManifest(options.sources);
  const ledger = '"' + schema + '".schema_migrations';
  const rollback = new Error("Preview only");
  let pending: string[] = [];
  try {
    await db.transaction(async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock($1::int,$2::int)", [...lockKey]);
      await tx.exec("SET LOCAL search_path=public,pg_temp");
      if (schema !== "public") await tx.exec('CREATE SCHEMA IF NOT EXISTS "' + schema + '"');
      await tx.exec(
        `CREATE TABLE IF NOT EXISTS ${ledger} (version text PRIMARY KEY,name text NOT NULL,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())`,
      );
      const { rows } = await tx.query(
        `SELECT version,name,checksum FROM ${ledger} ORDER BY version`,
      );
      for (const [i, row] of rows.entries()) {
        const f = manifest[i];
        if (!f || f.version !== row.version || f.name !== row.name || f.checksum !== row.checksum)
          throw Error("Migration ledger mismatch at " + String(row.version));
      }
      const next = manifest.slice(rows.length);
      pending = next.map((f) => f.name);
      if (dryRun) throw rollback;
      for (const f of next) {
        await tx.exec(f.sql);
        await tx.query(`INSERT INTO ${ledger}(version,name,checksum) VALUES ($1,$2,$3)`, [
          f.version,
          f.name,
          f.checksum,
        ]);
      }
      await seed?.(tx);
    });
  } catch (e) {
    if (e !== rollback) throw e;
  }
  return pending;
}

const moduleSql = { catalog: [catalog], costing: [costing], production: [production] };
const ledgerSql = `CREATE TABLE culina_modules (
 module text NOT NULL, version integer NOT NULL CHECK(version>0),
 checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(module,version))`;

/** Operator only. Extend a provisioned core without adopting or modifying host-owned schemas. */
export async function initializeModules(db: Database, config: Installation) {
  const { locationId, schema, required } = installationPlan(config);
  return db.transaction(async (tx) => {
    await lock(tx);
    await checkCore(tx, locationId);
    const applied: string[] = [];
    if (!schema || !required.length) return applied;
    const namespace = '"' + schema + '"';
    const exists = (await tx.query("SELECT 1 FROM pg_namespace WHERE nspname=$1", [schema])).rows
      .length;
    if (!exists) await tx.exec("CREATE SCHEMA " + namespace);
    await tx.exec("SET LOCAL search_path=" + namespace + ",pg_temp");
    if (!(await tx.query("SELECT 1 WHERE current_schema()=$1", [schema])).rows.length)
      throw Error("Operations schema unavailable");
    if (!exists) await tx.exec(ledgerSql);
    const versions = await installedVersions(tx, schema);
    for (const key of required) {
      for (const sql of moduleSql[key].slice(versions[key])) {
        const version = ++versions[key];
        await tx.exec(sql);
        await tx.query("INSERT INTO culina_modules(module,version,checksum) VALUES ($1,$2,$3)", [
          key,
          version,
          history[key][version - 1],
        ]);
        applied.push(key + "-" + String(version).padStart(3, "0"));
      }
    }
    // Replay the entire installed set, even for screens disabled since installation.
    await verifyStructure(tx, async () => {
      await tx.exec(ledgerSql);
      for (const key of Object.keys(moduleSql) as Store[]) {
        for (const sql of moduleSql[key].slice(0, versions[key])) await tx.exec(sql);
      }
    });
    return applied;
  });
}
