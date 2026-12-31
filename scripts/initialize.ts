import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Database, Session } from "../lib/db/index.ts";
import { initialize, migrateApplication, migrationManifest } from "../lib/db/migrations.ts";
import { neonId } from "../lib/membership.ts";
import { issuer } from "../lib/config.ts";
import { readConfiguration } from "../lib/configuration.ts";
import { legacyPreferences } from "../lib/environment.ts";
import { upgradeBusinessSettings } from "../lib/business-settings.ts";
import { endpoint, installationId } from "../lib/installation.ts";
import { inspectStorage, runtimeIdentity } from "../lib/readiness.ts";
import { runtimeAccess } from "../lib/runtime-access.ts";
import {
  installPlatform,
  installStorage,
  migrateConfiguration,
  onSession,
  type Setup,
} from "./configuration.ts";

type Stage = "core" | "configured" | "installed" | "ready";
type Operation = Setup & {
  bind?: boolean;
  link: { issuer: string; subject: string };
  existingActor?: string;
};
type Target = { id: string; database: string; runtime: string; operator: string };

export function setupTarget(runtime: string, operator: string, id?: string): Target {
  const a = endpoint(runtime),
    b = endpoint(operator);
  if (
    a.login === b.login ||
    a.database !== b.database ||
    !/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/.test(a.login)
  )
    throw Error("Invalid setup target");
  return { id: installationId(id), database: a.database, runtime: a.login, operator: b.login };
}

function profileDigest(operation: Operation) {
  const profile = upgradeBusinessSettings(legacyPreferences());
  return createHash("sha256")
    .update(JSON.stringify([profile, operation.link]))
    .digest("hex");
}

const sources = ["001_installation.sql", "002_owner_claim.sql"].map((name) => ({
  name,
  sql: readFileSync(new URL("./setup/" + name, import.meta.url), "utf8"),
}));
const manifest = migrationManifest(sources);

async function migrateSetup(tx: Session, target: Target) {
  if (!/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/.test(target.runtime)) throw Error("Invalid runtime role");
  await migrateApplication(onSession(tx), {
    schema: "culina_setup",
    lockKey: [1129663561, 30],
    sources,
  });
  const login = '"' + target.runtime + '"';
  await tx.exec(`GRANT USAGE ON SCHEMA culina_setup TO ${login};
    GRANT SELECT(id,stage,database_name,runtime_login,owner_pending,claim_id) ON culina_setup.installation TO ${login};
    REVOKE EXECUTE ON FUNCTION culina_setup.accept_owner(uuid,uuid,text) FROM ${login}`);
}

async function record(tx: Session, target: Target, operation: Operation, digest: string | null) {
  await migrateSetup(tx, target);
  const owner = operation.kind === "init" ? operation.ownerActorId : null;
  await tx.query(
    `INSERT INTO culina_setup.installation
       (id, database_name, runtime_login, operator_login, initial_owner, profile_digest, stage, owner_pending)
     VALUES ($1, current_database(), $2, current_user, $3, $4, $5,$6)`,
    [
      target.id,
      target.runtime,
      owner,
      digest,
      owner ? "core" : "installed",
      operation.kind === "init",
    ],
  );
}

async function checkpoint(
  tx: Session,
  target: Target,
  operation: Operation,
): Promise<{ stage: Stage; pending: boolean; upgraded: boolean } | null> {
  const schema = await tx.query("SELECT to_regnamespace('culina_setup') IS NOT NULL AS present");
  if (schema.rows[0]?.present === false) return null;
  // Never recreate a missing record or ledger in an existing setup schema.
  const history = await tx.query(
    "SELECT version,name,checksum FROM culina_setup.schema_migrations ORDER BY version",
  );
  if (
    history.rows.length < 1 ||
    history.rows.length > manifest.length ||
    history.rows.some(
      (row, i) =>
        row.version !== manifest[i].version ||
        row.name !== manifest[i].name ||
        row.checksum !== manifest[i].checksum,
    )
  )
    throw Error("Incompatible setup history");
  const { rows } = await tx.query(
    `SELECT stage, initial_owner, profile_digest,
            id=$1::uuid AND database_name=current_database() AND operator_login=current_user
            AND runtime_login=$2 AS bound
       FROM culina_setup.installation FOR UPDATE`,
    [target.id, target.runtime],
  );
  const row = rows[0];
  if (rows.length !== 1 || row.bound !== true) throw Error("Installation binding mismatch");
  const { stage } = row;
  if (stage !== "core" && stage !== "configured" && stage !== "installed" && stage !== "ready")
    throw Error("Unknown setup checkpoint");
  // Verify the old binding before appending setup history. Earlier installations
  // already provisioned an active account unless they stopped after core.
  const upgraded = history.rows.length < manifest.length;
  if (upgraded) {
    if (stage === "ready" && operation.kind !== "upgrade") throw Error("Upgrade setup first");
    await migrateSetup(tx, target);
  }
  const pending = (
    await tx.query("SELECT owner_pending FROM culina_setup.installation WHERE singleton")
  ).rows[0]?.owner_pending;
  if (typeof pending !== "boolean") throw Error("Invalid owner state");
  if (operation.kind === "init") {
    if (row.initial_owner !== operation.ownerActorId) throw Error("Conflicting initial owner");
    if (stage === "core" && row.profile_digest !== profileDigest(operation))
      throw Error("Conflicting initial profile");
    if (pending) {
      if ((await tx.query("SELECT 1 FROM public.manager_accounts LIMIT 1")).rows.length)
        throw Error("Conflicting bootstrap settings");
    } else {
      if (stage === "core") throw Error("Missing pending owner");
      const owner = await tx.query(
        "SELECT 1 FROM public.manager_accounts WHERE github_id=$1 AND active AND role='owner'",
        [operation.ownerActorId],
      );
      if (owner.rows.length !== 1) throw Error("Initial owner unavailable");
    }
  } else if (pending || stage === "core" || stage === "configured")
    throw Error("Resume initial setup first");
  return { stage, pending, upgraded };
}

async function advance(tx: Session, from: Stage, to: Stage) {
  const changed = await tx.query(
    `UPDATE culina_setup.installation SET stage=$1,profile_digest=NULL,updated_at=clock_timestamp()
     WHERE singleton AND stage=$2 RETURNING stage`,
    [to, from],
  );
  if (changed.rows.length !== 1 || changed.rows[0].stage !== to) throw Error("Checkpoint conflict");
  return to;
}

async function verifyRuntime(reader: Session, target: Target, challenge: string) {
  await reader.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
  if ((await runtimeIdentity(reader, target.database, target.runtime)) !== "valid")
    throw Error("Invalid runtime permissions or target");
  const proof = await reader.query("SELECT NOT pg_try_advisory_xact_lock($1::bigint) AS matches", [
    challenge,
  ]);
  if (proof.rows[0]?.matches !== true) throw Error("Database targets differ");
}

// A fresh transaction-scoped challenge proves even differently named pool and direct
// endpoints reach the same PostgreSQL database. No table or session state is needed.
async function preflight(tx: Session, runtime: Database, target: Target) {
  // Read a new snapshot after waiting on a concurrent installer, even on stricter defaults.
  await tx.exec("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
  const result = await tx.query(
    `SELECT 1 FROM pg_catalog.pg_roles r
     WHERE current_database()::text=$1 AND current_user::text=$2 AND session_user=current_user
       AND r.rolname=current_user AND r.rolcanlogin
       AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
       AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member=r.oid)
       AND has_database_privilege(current_database(),'CREATE')
       AND has_schema_privilege('public','USAGE') AND has_schema_privilege('public','CREATE')`,
    [target.database, target.operator],
  );
  if (result.rows.length !== 1) throw Error("Invalid operator permissions or target");
  // Serialize each transition with the core installer. Re-read the checkpoint after waiting.
  await tx.exec("SET LOCAL search_path=public,pg_temp; SELECT pg_advisory_xact_lock(1129663561,1)");
  const challenge = randomBytes(8).readBigInt64BE().toString();
  await tx.query("SELECT pg_advisory_xact_lock($1::bigint)", [challenge]);
  await runtime.transaction(async (reader) => {
    await verifyRuntime(reader, target, challenge);
    if (!(await runtimeAccess(reader, { managed: true, beforeGrants: true })))
      throw Error("Excessive runtime privileges");
  });
  return challenge;
}

// A trusted operator binds an existing account by its stable actor key, never by email.
// Retry only the same pair. The application role cannot insert a mapping for an old account.
export async function linkAccount(tx: Session, actor: string, link: Operation["link"]) {
  if (
    !/^[1-9][0-9]{0,19}$/.test(actor) ||
    !neonId(link.subject) ||
    issuer(link.issuer) !== link.issuer
  )
    throw Error("Invalid member binding");
  const check = await tx.query(
    `SELECT 1 FROM public.manager_accounts WHERE github_id=$1 AND active
     AND NOT EXISTS (SELECT FROM culina_config.neon_accounts WHERE issuer<>$2)
     FOR UPDATE`,
    [actor, link.issuer],
  );
  if (check.rows.length !== 1) throw Error("Missing active member");
  await tx.query(
    "INSERT INTO culina_config.neon_accounts(actor_id,issuer,subject) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
    [actor, link.issuer, link.subject],
  );
  const result = await tx.query(
    "SELECT 1 FROM culina_config.neon_accounts WHERE actor_id=$1 AND issuer=$2 AND subject=$3",
    [actor, link.issuer, link.subject],
  );
  if (result.rows.length !== 1) throw Error("Conflicting member binding");
}

async function next(
  tx: Session,
  runtime: Database,
  target: Target,
  operation: Operation,
): Promise<Stage> {
  const challenge = await preflight(tx, runtime, target);
  const current = await checkpoint(tx, target, operation);
  const stage = current?.stage ?? null;
  if (current?.upgraded && stage === "installed") return "installed";
  const db = onSession(tx);
  if (!stage && operation.kind === "init") {
    const empty = await tx.query(
      `SELECT NOT EXISTS (SELECT FROM pg_catalog.pg_namespace n
       LEFT JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid
       WHERE n.nspname IN ('operations','culina_config') OR
         (n.nspname='public' AND c.relkind IN ('r','p','f','m','v','S'))) AS empty`,
    );
    if (empty.rows[0]?.empty !== true) throw Error("Initial setup requires an empty database");
    const digest = profileDigest(operation);
    await initialize(db, { kind: "fresh", runtimeRole: target.runtime });
    await record(tx, target, operation, digest);
    return "core";
  }
  if (operation.kind === "upgrade" && (stage === null || stage === "ready")) {
    if (!stage && !operation.bind) throw Error("Review and bind the existing installation first");
    // Keep upgrades atomic. Do not turn an empty target into an upgrade or provision another owner.
    const owner = await tx.query(
      "SELECT 1 FROM public.manager_accounts WHERE active AND role='owner' LIMIT 1",
    );
    if (!owner.rows.length) throw Error("Missing active owner");
    await installPlatform(db, target.runtime, operation);
    if (!operation.existingActor) throw Error("Select the verified legacy actor");
    await linkAccount(tx, operation.existingActor, operation.link);
    const linkedOwner = await tx.query(
      `SELECT 1 FROM public.manager_accounts a JOIN culina_config.neon_accounts n ON a.github_id=n.actor_id
       WHERE a.active AND a.role='owner' AND n.issuer=$1 LIMIT 1`,
      [operation.link.issuer],
    );
    if (!linkedOwner.rows.length) throw Error("Link an active owner first");
    if (stage) {
      await migrateSetup(tx, target);
      return advance(tx, stage, "installed");
    }
    await record(tx, target, operation, null);
    return "installed";
  }
  if (stage === "core") {
    if (operation.kind !== "init") throw Error("Unexpected setup stage");
    await migrateConfiguration(tx, operation);
    await linkAccount(tx, operation.ownerActorId, operation.link);
    await tx.exec("UPDATE culina_setup.installation SET owner_pending=false WHERE singleton");
    return advance(tx, stage, "configured");
  }
  if (operation.kind === "init") {
    if (current?.pending) throw Error("Resolve existing owner authorization before upgrading");
    const found = await tx.query(
      "SELECT 1 FROM culina_config.neon_accounts WHERE actor_id=$1 AND issuer=$2 AND subject=$3",
      [operation.ownerActorId, operation.link.issuer, operation.link.subject],
    );
    if (found.rows.length !== 1) throw Error("Owner identity mismatch");
  }
  if (stage === "configured") {
    const { settings } = await readConfiguration(tx);
    await installStorage(tx, target.runtime, settings);
    return advance(tx, stage, "installed");
  }
  if (stage !== "installed" && stage !== "ready") throw Error("Invalid setup state");
  await runtime.transaction(async (reader) => {
    await verifyRuntime(reader, target, challenge);
    if (
      (await inspectStorage(reader, target.id, true, operation.link.issuer)) !==
      (current?.pending ? "claim" : "ready")
    )
      throw Error("Runtime verification failed");
  });
  return stage === "ready" ? stage : advance(tx, stage, "ready");
}

/** Each notification follows a commit. A retry always consults the database on a new transaction. */
export async function initializePlatform(
  operator: Database,
  runtime: Database,
  target: Target,
  operation: Operation,
  committed: (stage: Stage) => void = () => {},
) {
  for (;;) {
    const stage = await operator.transaction((tx) => next(tx, runtime, target, operation));
    committed(stage);
    if (stage === "ready") return;
  }
}
