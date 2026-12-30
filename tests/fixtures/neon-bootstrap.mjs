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
const connections = [];
const connect = (raw) => {
  const url = new URL(raw);
  assert.equal(url.hostname, host);
  assert.equal(url.pathname, "/" + name);
  assert.equal(url.searchParams.get("sslmode"), "verify-full");
  connections.push(url.username);
  url.hostname = "127.0.0.1";
  url.port = String(port);
  url.search = "";
  return connection(url.href);
};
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
  console.log(
    "Linked setup passed with generated roles, interruption, retry, hosted readiness and owner authorization.",
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
  await service.query("DROP DATABASE IF EXISTS " + name + " WITH (FORCE)");
  for (const login of [runtime, operator, role]) {
    assert.match(login, /^[a-z0-9_]+$/);
    await service.query("DROP ROLE IF EXISTS " + login);
  }
  await service.end();
}
