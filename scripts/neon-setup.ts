import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { withDatabase, type Database, type Session } from "../lib/db/index.ts";
import { initializePlatform, setupTarget } from "./initialize.ts";
import { neonId } from "../lib/membership.ts";
import { issuer } from "../lib/config.ts";
import { neonDirect } from "../lib/neon.mjs";
import { endpoint, installationId } from "../lib/installation.ts";

// One pair per database, even when two operators start from different machines.
// Never adopt another installation's roles or reset their passwords.
export function roleNames(database: string) {
  const suffix = createHash("sha256").update(database).digest("hex").slice(0, 16);
  return { runtime: "culina_runtime_" + suffix, operator: "culina_operator_" + suffix };
}

export function newPlan(admin: URL, owner: string, authority: string) {
  const names = roleNames(endpoint(admin.href).database);
  function login(name: string) {
    const url = new URL(admin);
    url.username = name;
    url.password = randomBytes(32).toString("hex");
    return url.href;
  }
  return {
    DATABASE_URL: login(names.runtime),
    MIGRATION_DATABASE_URL: login(names.operator),
    OWNER_NEON_ID: owner,
    NEON_AUTH_BASE_URL: issuer(authority),
    CULINA_INSTALLATION_ID: randomUUID(),
    NEON_AUTH_COOKIE_SECRET: randomBytes(32).toString("hex"),
  };
}

type Plan = ReturnType<typeof newPlan>;

function privatePath(path: string, directory: boolean) {
  const info = lstatSync(path);
  if (
    !(directory ? info.isDirectory() : info.isFile() && info.nlink === 1) ||
    (process.platform !== "win32" && (info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0))
  )
    throw Error("Unsafe setup path");
}

function settings(values: Record<string, string>) {
  return Object.entries(values)
    .map(([key, value]) => key + "=" + value + "\n")
    .join("");
}

// These files are outside the checkout and are never auto-loaded by Next or npm.
// Persist the generated pair before any database commit so an interrupted run can resume.
export function loadPlan(directory: string, owner: string, authority: string, admin?: URL) {
  if (!neonId(owner) || issuer(authority) !== authority) throw Error("Invalid owner");
  const path = join(directory, "operator.env");
  if (!existsSync(directory) && admin) mkdirSync(directory, { mode: 0o700 });
  privatePath(directory, true);
  if (!existsSync(path)) {
    if (!admin) throw Error("No saved installation");
    const plan = newPlan(admin, owner, authority);
    writeFileSync(path, settings(plan), { flag: "wx", mode: 0o600 });
    return { plan, resume: false };
  }
  privatePath(path, false);
  const env = parseEnv(readFileSync(path, "utf8"));
  const runtime = neonDirect(env.DATABASE_URL);
  const operator = neonDirect(env.MIGRATION_DATABASE_URL);
  if (!runtime || !operator) throw Error("Missing profile");
  const names = roleNames(endpoint(runtime.href).database);
  if (
    env.OWNER_NEON_ID !== owner ||
    env.NEON_AUTH_BASE_URL !== authority ||
    !/^[a-f0-9]{64}$/.test(env.NEON_AUTH_COOKIE_SECRET ?? "") ||
    installationId(env.CULINA_INSTALLATION_ID ?? "") !== env.CULINA_INSTALLATION_ID ||
    runtime.href !== env.DATABASE_URL ||
    operator.href !== env.MIGRATION_DATABASE_URL ||
    runtime.username !== names.runtime ||
    operator.username !== names.operator ||
    runtime.password === operator.password ||
    ![runtime, operator].every((url) => /^[a-f0-9]{64}$/.test(url.password)) ||
    ![operator, admin].every(
      (url) => !url || (url.host === runtime.host && url.pathname === runtime.pathname),
    )
  )
    throw Error("Profile does not match installation");
  return { plan: env as Plan, resume: true };
}

export function exportRuntime(directory: string, plan: Plan) {
  const { CULINA_INSTALLATION_ID, NEON_AUTH_BASE_URL, NEON_AUTH_COOKIE_SECRET } = plan;
  const runtime = new URL(plan.DATABASE_URL);
  runtime.searchParams.set("application_name", "culina-" + CULINA_INSTALLATION_ID);
  const DATABASE_URL = runtime.href;
  const path = join(directory, "vercel.env");
  const value = settings({ DATABASE_URL, NEON_AUTH_BASE_URL, NEON_AUTH_COOKIE_SECRET });
  privatePath(directory, true);
  if (existsSync(path)) {
    privatePath(path, false);
    if (readFileSync(path, "utf8") !== value) throw Error("Different export already exists");
    return;
  }
  writeFileSync(path, value, { flag: "wx", mode: 0o600 });
}

export async function prepareRoles(
  db: Database,
  admin: URL,
  plan: Plan,
  resume: boolean,
  record?: (tx: Session) => Promise<void>,
) {
  const { database, login } = endpoint(admin.href);
  const names = roleNames(database);
  const runtime = new URL(plan.DATABASE_URL);
  const operator = new URL(plan.MIGRATION_DATABASE_URL);
  if (
    names.runtime !== runtime.username ||
    names.operator !== operator.username ||
    [runtime, operator].some((url) => url.host !== admin.host || url.pathname !== admin.pathname)
  )
    throw Error("Wrong setup target");

  return db.transaction(async (tx) => {
    await tx.exec("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    await tx.exec(
      "SET LOCAL search_path=pg_catalog,pg_temp; SELECT pg_advisory_xact_lock(1129663561,1)",
    );
    const { rows } = await tx.query(
      `SELECT current_database()::text=$1 AND current_user::text=$2 AND session_user=current_user AS bound,
        (SELECT count(*)::int FROM pg_roles WHERE rolname IN ($3,$4)) AS existing,
        NOT EXISTS (SELECT FROM pg_namespace WHERE nspname IN ('operations','culina_config','culina_setup','culina_managed'))
        AND NOT EXISTS (
          SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname !~ '^pg_' AND n.nspname NOT IN ('information_schema','neon_auth')
            AND c.relkind IN ('r','p','f','m','v','S')
        ) AS empty`,
      [database, login, names.runtime, names.operator],
    );
    const state = rows[0];
    if (!state?.bound) throw Error("Wrong database or administrator");
    // On retry the two existing passwords must authenticate and pass the ordinary setup checks.
    if (resume && state.existing === 2) return;
    if (state.existing !== 0 || !state.empty) throw Error("Database or role collision");

    // PostgreSQL utility statements cannot bind parameters. Keep passwords out of
    // client SQL text and scope the inputs to this transaction and its dedicated lease.
    await tx.query(
      `SELECT set_config('culina.runtime_name',$1,true),
        set_config('culina.operator_name',$2,true),
        set_config('culina.runtime_password',$3,true) IS NOT NULL,
        set_config('culina.operator_password',$4,true) IS NOT NULL`,
      [names.runtime, names.operator, runtime.password, operator.password],
    );
    await tx.exec(`DO $roles$
      DECLARE
        app text := current_setting('culina.runtime_name');
        op text := current_setting('culina.operator_name');
      BEGIN
        EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L',app,current_setting('culina.runtime_password'));
        EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L',op,current_setting('culina.operator_password'));
        EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I',current_database(),app);
        EXECUTE format('GRANT CONNECT, CREATE ON DATABASE %I TO %I',current_database(),op);
        EXECUTE format('GRANT CREATE ON SCHEMA public TO %I',op);
        EXECUTE format('GRANT USAGE ON SCHEMA public TO %I WITH GRANT OPTION',op);
        IF has_database_privilege(app,current_database(),'CREATE')
           OR has_schema_privilege(app,'public','CREATE')
           OR NOT has_database_privilege(op,current_database(),'CREATE')
           OR NOT has_schema_privilege(op,'public','CREATE')
           OR NOT has_schema_privilege(op,'public','USAGE WITH GRANT OPTION')
        THEN RAISE EXCEPTION 'Incompatible database grants';
        END IF;
      END $roles$`);
    // A managed installation must be recoverable even if the runner stops after COMMIT.
    if (record) await record(tx);
  });
}

// Resolve the administrator lease first and close it before starting any migrations.
// All storage, grants and owner claims still use the ordinary two-login protocol.
export async function runNeonSetup(
  connect: (url: string) => Parameters<typeof withDatabase>[0],
  plan: Plan,
  admin: URL,
  resume: boolean,
  report: (stage: string) => void = () => {},
) {
  const binding = setupTarget(
    plan.DATABASE_URL,
    plan.MIGRATION_DATABASE_URL,
    plan.CULINA_INSTALLATION_ID,
  );
  await withDatabase(connect(admin.href), (db) => prepareRoles(db, admin, plan, resume));
  report("roles");
  await withDatabase(connect(plan.MIGRATION_DATABASE_URL), (operator) =>
    withDatabase(connect(plan.DATABASE_URL), (runtime) =>
      initializePlatform(
        operator,
        runtime,
        binding,
        {
          kind: "init",
          ownerActorId: "1",
          link: { subject: plan.OWNER_NEON_ID, issuer: plan.NEON_AUTH_BASE_URL },
        },
        report,
      ),
    ),
  );
}
