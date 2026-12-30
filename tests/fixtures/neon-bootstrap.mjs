// Run from each installed app against the same disposable PostgreSQL service as check-starter.
// The only substitution is the network boundary. Every pool connects to loopback.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "pg";

const port = Number(process.env.CULINA_CI_PORT);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const app = (path) => import(pathToFileURL(resolve(path)));
const { loadPlan, runNeonSetup, exportRuntime } = await app("scripts/neon-setup.ts");
const { connection } = await app("lib/storage.ts");
const { neonDirect } = await app("lib/neon.mjs");
const { readiness } = await app("lib/readiness.ts");
const { managedDatabase } = await app("scripts/managed-database.ts");
const { roleNames } = await app("scripts/neon-setup.ts");
const name = "linked_" + randomBytes(8).toString("hex");
const role = name + "_owner";
const secret = randomBytes(24).toString("hex");
const service = new Client({
  host: "127.0.0.1",
  port,
  user: "postgres",
  database: "culina_ci",
  password: "disposable-ci",
});
const directory = mkdtempSync(join(tmpdir(), "culina-linked-"));
const host = "ep-culina-fixture.us-east-2.aws.neon.tech";
const admin = neonDirect(
  "postgresql://" + role + ":" + secret + "@" + host + "/" + name + "?sslmode=require",
);
const initial = loadPlan(directory, "101", admin);
const runtime = new URL(initial.plan.DATABASE_URL).username;
const operator = new URL(initial.plan.MIGRATION_DATABASE_URL).username;
const fresh = name + "_managed";
const pair = roleNames(fresh);
const connections = [];
const loopback = (raw, expected) => {
  const url = new URL(raw);
  assert.equal(url.hostname, host);
  assert.equal(url.pathname, "/" + expected);
  assert.equal(url.searchParams.get("sslmode"), "verify-full");
  connections.push(url.username);
  url.hostname = "127.0.0.1";
  url.port = String(port);
  url.search = "";
  return connection(url.href);
};
const connect = (raw) => loopback(raw, name);

async function managedChecks() {
  const target = {
    operation: "connect-existing",
    database: name,
    owner: "101",
    scope: "a".repeat(64),
  };
  const existing = async (login) => {
    if (login === "neondb_owner") return admin;
    assert.ok([operator, runtime].includes(login));
    return new URL(
      login === runtime ? initial.plan.DATABASE_URL : initial.plan.MIGRATION_DATABASE_URL,
    );
  };
  const attach = (config) =>
    managedDatabase(
      connect,
      config,
      existing,
      () => {},
      () => {},
    );
  await assert.rejects(attach({ ...target, owner: "102" }), /Unknown installation/);
  const adopted = await attach(target);
  assert.ok(adopted.CULINA_INSTALLATION_ID === initial.plan.CULINA_INSTALLATION_ID);
  assert.ok(adopted.DATABASE_URL === initial.plan.DATABASE_URL);
  await assert.rejects(attach({ ...target, scope: "b".repeat(64) }), /binding mismatch/);
  await attach({ ...target, operation: "authorize-owner" });

  // Disposable provider double. Mirror the bound role inputs for this loopback
  // database so a new runner can retrieve the same credentials after a commit.
  await service.query("CREATE DATABASE " + fresh + " OWNER " + role);
  const generated = new Map();
  const account = new URL(admin);
  account.pathname = "/" + fresh;
  const lookup = async (login) => {
    if (login === "neondb_owner") return account;
    assert.ok(generated.has(login));
    const url = new URL(account);
    url.username = login;
    url.password = generated.get(login);
    return url;
  };
  const isolated = (url) => {
    const pool = loopback(url, fresh);
    pool.on("connect", (client) => {
      const query = client.query.bind(client);
      client.query = (text, params, ...rest) => {
        if (typeof text === "string" && text.includes("set_config('culina.runtime_name'")) {
          assert.equal(generated.size, 0);
          generated.set(params[0], params[2]);
          generated.set(params[1], params[3]);
        }
        return query(text, params, ...rest);
      };
    });
    return pool;
  };
  const run = (operation, report = () => {}) =>
    managedDatabase(
      isolated,
      { ...target, database: fresh, scope: "b".repeat(64), operation },
      lookup,
      report,
      () => {},
    );
  await assert.rejects(run("authorize-owner"), /Missing deployment binding/);
  for (const stop of ["logins", "configured"]) {
    await assert.rejects(
      run("install", (stage) => {
        if (stage === stop) throw Error("interrupted");
      }),
      /interrupted/,
    );
  }
  const settings = await run("install");
  assert.notEqual(settings.CULINA_INSTALLATION_ID, adopted.CULINA_INSTALLATION_ID);
  const again = await run("install");
  assert.ok(settings.CULINA_INSTALLATION_ID === again.CULINA_INSTALLATION_ID);
  assert.ok(settings.DATABASE_URL === again.DATABASE_URL);
  await assert.rejects(run("upgrade"), /Resume initial setup/);
  await run("authorize-owner");
  const appPool = isolated(settings.DATABASE_URL);
  try {
    const check = await appPool.query(
      "SELECT has_schema_privilege('culina_managed','USAGE') AS exposed, owner_pending, claim_id IS NOT NULL AS issued FROM culina_setup.installation",
    );
    assert.deepEqual(check.rows, [{ exposed: false, owner_pending: true, issued: true }]);
    const { rows } = await appPool.query(
      "SELECT culina_setup.accept_owner(id,claim_id,'101') AS accepted FROM culina_setup.installation",
    );
    assert.equal(rows[0].accepted, true);
  } finally {
    await appPool.end();
  }
  await assert.rejects(run("authorize-owner"), /Initial authorization unavailable/);
  await run("upgrade");
  await run("install");
  console.log(
    "Managed setup passed with existing and fresh databases, interruptions, isolation and authorization.",
  );
}
await service.connect();
try {
  await service.query(
    "CREATE ROLE " + role + " LOGIN CREATEROLE CREATEDB PASSWORD '" + secret + "'",
  );
  await service.query("CREATE DATABASE " + name + " OWNER " + role);
  const init = { kind: "init", admin, resume: false };
  await assert.rejects(
    runNeonSetup(connect, initial.plan, init, (stage) => {
      if (stage === "roles") throw Error("simulated interruption");
    }),
    /simulated interruption/,
  );
  assert.deepEqual(connections, [role]);
  const { plan, resume } = loadPlan(directory, "101", admin);
  assert.ok(resume);
  const stages = [];
  assert.equal(
    await runNeonSetup(connect, plan, { ...init, resume }, (stage) => stages.push(stage)),
    runtime,
  );
  assert.deepEqual(stages, ["roles", "core", "configured", "installed", "ready"]);
  assert.deepEqual(connections, [role, role, operator, runtime]);
  exportRuntime(directory, plan);
  await runNeonSetup(connect, plan, { ...init, resume });
  Object.assign(process.env, {
    VERCEL: "1",
    VERCEL_ENV: "production",
    VERCEL_PROJECT_PRODUCTION_URL: "shop.example",
    CULINA_INSTALLATION_ID: plan.CULINA_INSTALLATION_ID,
    SESSION_KEY: plan.SESSION_KEY,
    GITHUB_CLIENT_ID: "fixture",
    GITHUB_CLIENT_SECRET: "fixture",
    DATABASE_URL: plan.DATABASE_URL.replace(host, host.replace(".", "-pooler.")).replace(
      "verify-full",
      "require",
    ),
    DATABASE_URL_UNPOOLED: plan.DATABASE_URL.replace("verify-full", "require"),
    PGPASSWORD: new URL(plan.DATABASE_URL).password,
  });
  assert.equal(await readiness(connect), "claim");
  assert.equal(connections.at(-1), runtime);
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
  await runNeonSetup(connect, loadPlan(directory, "101").plan, { kind: "authorize-owner" });
  assert.deepEqual(connections.slice(-2), [operator, runtime]);
  await managedChecks();
  console.log(
    "Linked setup passed with generated roles, interruption, retry, hosted readiness and owner authorization.",
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
  await service.query("DROP DATABASE IF EXISTS " + fresh + " WITH (FORCE)");
  await service.query("DROP DATABASE IF EXISTS " + name + " WITH (FORCE)");
  for (const login of [runtime, operator, pair.runtime, pair.operator, role]) {
    assert.match(login, /^[a-z0-9_]+$/);
    await service.query("DROP ROLE IF EXISTS " + login);
  }
  await service.end();
}
