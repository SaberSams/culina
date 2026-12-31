import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseEnv } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { neonDirect } from "../lib/neon.mjs";
import { exportRuntime, loadPlan, newPlan, prepareRoles } from "../scripts/neon-setup.ts";

// Offline metadata only. No driver receives a provider hostname.
const host = "ep-culina-fixture.us-west-2.aws.neon.tech";
const pool = host.replace(".", "-pooler.");
const password = "synthetic-private:/%+@";
const url = (login, endpoint) =>
  "postgresql://" +
  login +
  ":" +
  encodeURIComponent(password) +
  "@" +
  endpoint +
  "/neondb?sslmode=require&channel_binding=require";
const admin = neonDirect(url("neondb_owner", host));
const production = {
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_PROJECT_PRODUCTION_URL: "culina.example",
  CULINA_INSTALLATION_ID: randomUUID(),
};
const linked = {
  DATABASE_URL: url("food_runtime", pool),
  DATABASE_URL_UNPOOLED: url("food_runtime", host),
  PGHOST: pool,
  PGHOST_UNPOOLED: host,
  PGUSER: "food_runtime",
  PGDATABASE: "neondb",
  PGPASSWORD: password,
  POSTGRES_URL: url("food_runtime", pool),
  POSTGRES_PRISMA_URL: url("food_runtime", pool) + "&pgbouncer=true&connect_timeout=12",
  POSTGRES_URL_NO_SSL: url("food_runtime", pool).replace("sslmode=require", "sslmode=disable"),
  POSTGRES_URL_NON_POOLING: url("food_runtime", host),
  POSTGRES_PASSWORD: password,
  POSTGRES_USER: "food_runtime",
  POSTGRES_HOST: host,
  POSTGRES_DATABASE: "neondb",
};

function run(env, args, status) {
  const result = spawnSync(process.execPath, ["--experimental-strip-types", ...args], {
    env,
    encoding: "utf8",
    timeout: 15000,
  });
  assert.ifError(result.error);
  assert.ok(
    !/synthetic-private|postgresql:\/\//.test(result.stdout + result.stderr),
    "Leaked a connection value",
  );
  assert.equal(result.status, status, result.stderr);
  return result.stdout.trim();
}
const build = [
  "--input-type=module",
  "-e",
  'import {databaseUrl} from "./lib/config.ts"; databaseUrl("DATABASE_URL");',
];
const authority = "https://auth.example/neondb/auth";
const subject = "00000000-0000-4000-8000-000000000001";
const runtime = [
  "--input-type=module",
  "-e",
  `
  import { databaseUrl } from "./lib/config.ts";
  const u = new URL(databaseUrl("DATABASE_URL"));
  if (decodeURIComponent(u.password)!==process.env[(process.env.CULINA_NEON_PREFIX ? "FOOD_" : "")+"PGPASSWORD"]) throw Error("Invalid password encoding");
  console.log(u.hostname + u.search);
`,
];

test("Vercel connections accept one Neon integration and upgrade TLS without using a legacy URL", () => {
  const prefixed = Object.fromEntries(
    Object.entries(linked).map(([key, value]) => ["FOOD_" + key, value]),
  );
  for (const env of [
    { ...production, ...linked },
    { ...production, ...prefixed, CULINA_NEON_PREFIX: "FOOD" },
  ]) {
    run(env, build, 0);
    assert.equal(run(env, runtime, 0), host + "?sslmode=verify-full&channel_binding=require");
  }

  run({ ...production, ...linked }, ["scripts/neon.ts"], 1);
});

test("mismatched, ambiguous, elevated, public or preview credentials fail closed", () => {
  const env = { ...production, ...linked };
  for (const overrides of [
    { DATABASE_URL_UNPOOLED: linked.DATABASE_URL },
    { DATABASE_URL_UNPOOLED: undefined },
    { DATABASE_URL: linked.DATABASE_URL.replace("ep-culina-", "ep-other-") },
    { DATABASE_URL: linked.DATABASE_URL.replace("/neondb?", "/other?") },
    { DATABASE_URL: linked.DATABASE_URL.replace("food_runtime", "other") },
    { DATABASE_URL: linked.DATABASE_URL.replace("synthetic-private", "different") },
    { POSTGRES_PRISMA_URL: linked.POSTGRES_PRISMA_URL + "&user=other" },
    { POSTGRES_URL_NO_SSL: linked.POSTGRES_URL_NO_SSL.replace("food_runtime", "other") },
    { PGUSER: "neondb_owner" },
    { PGHOST: "localhost" },
    { PGPASSWORD: "different" },
    { NEXT_PUBLIC_DATABASE_URL: linked.DATABASE_URL },
    { SECOND_DATABASE_URL: linked.DATABASE_URL },
    { MIGRATION_DATABASE_URL: linked.DATABASE_URL },
    { VERCEL_ENV: "preview" },
    { CULINA_INSTALLATION_ID: undefined },
  ])
    run({ ...env, ...overrides }, build, 1);
  for (const login of ["neondb_owner", "postgres", "culina_operator_example", "food_migrator"]) {
    const elevated = {
      ...production,
      DATABASE_URL: url(login, pool),
      DATABASE_URL_UNPOOLED: url(login, host),
    };
    run(elevated, build, 1);
    run(elevated, runtime, 1);
    run({ ...production, DATABASE_URL: neonDirect(url(login, host)).href }, build, 1);
  }
  const exposed = Object.fromEntries(
    Object.entries(linked).map(([key, v]) => ["NEXT_PUBLIC_" + key, v]),
  );
  run({ ...production, ...exposed, CULINA_NEON_PREFIX: "NEXT_PUBLIC" }, build, 1);
});

test("bootstrap rejects unsafe transports, option overrides, missing passwords and ambiguous hosts", () => {
  const source = linked.DATABASE_URL;
  for (const value of [
    source.replace(".neon.tech", ".neon.tech.example"),
    source.replace(host.split(".")[1], ""),
    source.replace(".tech/", ".tech:6432/"),
    source.replace("require", "disable"),
    source.replace("postgresql:", "https:"),
    source.replace(":" + encodeURIComponent(password), ""),
    source + "&sslmode=disable",
    source + "&host=other",
    source + "&password=other",
    source + "&options=-c",
    source.replace("neondb?", "other%2fdb?"),
    "synthetic-private",
  ])
    assert.throws(() => neonDirect(value));
});

test("interrupted setup keeps the original target and secrets in a private profile, excluding admin from both files", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "culina-neon-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "profile");
  assert.throws(() => loadPlan(path, subject, authority));
  const { plan, resume } = loadPlan(path, subject, authority, admin);
  assert.equal(resume, false);
  const again = loadPlan(path, subject, authority, admin);
  assert.equal(again.resume, true);
  assert.deepEqual(again.plan, plan);
  assert.throws(() => loadPlan(path, randomUUID(), authority, admin));
  assert.throws(() =>
    loadPlan(path, subject, authority, new URL(admin.href.replace("ep-culina", "ep-elsewhere"))),
  );
  assert.throws(() =>
    loadPlan(path, subject, authority, new URL(admin.href.replace("/neondb?", "/other?"))),
  );
  assert.throws(() => loadPlan(path, "1\nOTHER=bad", authority, admin));
  assert.notEqual(
    new URL(plan.DATABASE_URL).password,
    new URL(plan.MIGRATION_DATABASE_URL).password,
  );
  exportRuntime(path, plan);
  exportRuntime(path, plan);
  assert.throws(() => exportRuntime(path, { ...plan, NEON_AUTH_COOKIE_SECRET: "ab".repeat(32) }));
  const imported = parseEnv(readFileSync(join(path, "vercel.env"), "utf8"));
  assert.deepEqual(Object.keys(imported).sort(), [
    "DATABASE_URL",
    "NEON_AUTH_BASE_URL",
    "NEON_AUTH_COOKIE_SECRET",
  ]);
  for (const name of ["operator.env", "vercel.env"]) {
    const file = join(path, name);
    assert.doesNotMatch(readFileSync(file, "utf8"), /synthetic-private|neondb_owner/);
    if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  }
  if (process.platform !== "win32") {
    chmodSync(join(path, "operator.env"), 0o644);
    assert.throws(() => loadPlan(path, subject, authority, admin));
  }
});

test("role provisioning is transactional, refuses occupied targets and keeps role credentials out of SQL text", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const {
    rows: [{ database, login }],
  } = await db.query("SELECT current_database() AS database, current_user AS login");
  const local = new URL("postgresql://" + login + ":fixture@localhost/" + database);
  const plan = newPlan(local, subject, authority);
  const runtime = new URL(plan.DATABASE_URL);
  const operator = new URL(plan.MIGRATION_DATABASE_URL);
  const count = async () =>
    (
      await db.query("SELECT count(*)::int AS total FROM pg_roles WHERE rolname IN ($1,$2)", [
        runtime.username,
        operator.username,
      ])
    ).rows[0].total;
  await db.exec("CREATE TABLE sentinel (id integer); INSERT INTO sentinel VALUES (1)");
  await assert.rejects(prepareRoles(db, local, plan, false), /collision/);
  assert.equal(await count(), 0);
  assert.equal((await db.query("SELECT id FROM sentinel")).rows[0].id, 1);
  await db.exec("DROP TABLE sentinel");
  await db.exec("GRANT CREATE ON SCHEMA public TO PUBLIC");
  await assert.rejects(prepareRoles(db, local, plan, false), /Incompatible database grants/);
  assert.equal(await count(), 0);
  await db.exec("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
  const statements = [];
  const audit = {
    transaction: (work) =>
      db.transaction((tx) =>
        work({
          query(sql, args) {
            statements.push(sql);
            return tx.query(sql, args);
          },
          exec(sql) {
            statements.push(sql);
            return tx.exec(sql);
          },
        }),
      ),
  };
  await prepareRoles(audit, local, plan, false);
  assert.equal(await count(), 2);
  assert.ok(
    !statements.some((sql) => sql.includes(runtime.password) || sql.includes(operator.password)),
  );
  const grants = await db.query(
    `SELECT rolname, rolcreaterole OR rolcreatedb OR rolsuper OR rolbypassrls AS elevated,
    has_database_privilege(rolname,current_database(),'CREATE') AS create_schema,
    has_schema_privilege(rolname,'public','CREATE') AS create_table
    FROM pg_roles WHERE rolname IN ($1,$2) ORDER BY rolname`,
    [runtime.username, operator.username],
  );
  assert.deepEqual(grants.rows, [
    { rolname: operator.username, elevated: false, create_schema: true, create_table: true },
    { rolname: runtime.username, elevated: false, create_schema: false, create_table: false },
  ]);
  await assert.rejects(
    prepareRoles(db, local, newPlan(local, randomUUID(), authority), false),
    /collision/,
  );
  const before = statements.length;
  await prepareRoles(audit, local, plan, true);
  assert.ok(!statements.slice(before).some((sql) => /CREATE ROLE|ALTER ROLE|GRANT /.test(sql)));
  await assert.rejects(
    prepareRoles(db, new URL(local.href.replace(login + ":", "other:")), plan, true),
    /administrator/,
  );
});
