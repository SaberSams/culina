import assert from "node:assert/strict";
import test from "node:test";
import { guidance, readiness } from "../starter/lib/readiness.ts";
import { configurationHistory } from "../starter/lib/configuration.ts";

const runtime = {
  APP_ORIGIN: "https://synthetic.example",
  GITHUB_CLIENT_ID: "fixture-client",
  GITHUB_CLIENT_SECRET: "fixture-secret",
  SESSION_KEY: "ab".repeat(32),
  DATABASE_URL: "postgresql://runtime%2Duser:fixture-password@localhost/shop%2Dtest",
};

// This test file runs in its own Node process. Keep the environment object captured at import.
function configure(overrides = {}) {
  for (const name of Object.keys(process.env))
    if (
      /^(VERCEL|CULINA_DEV_|CULINA_INSTALLATION_ID|ALLOW_SYNTHETIC_SEED|OWNER_GITHUB_ID|MIGRATION_DATABASE_URL)/.test(
        name,
      )
    )
      delete process.env[name];
  Object.assign(process.env, runtime, overrides);
}
test.beforeEach(() => configure());

test("deployment and credential failures reject before opening a connection", async () => {
  let attempts = 0;
  const connect = () => {
    attempts++;
    throw Error("unexpected connection");
  };
  for (const env of [
    { VERCEL_ENV: "preview", VERCEL: "1" },
    { VERCEL_ENV: "production", VERCEL: "1", VERCEL_TARGET_ENV: "staging" },
    { VERCEL_PROJECT_PRODUCTION_URL: "synthetic.example" },
    { MIGRATION_DATABASE_URL: runtime.DATABASE_URL },
    { ALLOW_SYNTHETIC_SEED: "yes" },
    { OWNER_GITHUB_ID: "101" },
  ]) {
    configure(env);
    assert.equal(await readiness(connect), "deployment");
  }
  for (const env of [
    { APP_ORIGIN: "http://synthetic.example" },
    { SESSION_KEY: "invalid" },
    { GITHUB_CLIENT_SECRET: "" },
    { DATABASE_URL: "postgresql://runtime:fixture@remote.example/shop" },
    { DATABASE_URL: runtime.DATABASE_URL + "?host=elsewhere" },
    { DATABASE_URL: runtime.DATABASE_URL + "?sslmode=verify-full&sslmode=disable" },
  ]) {
    configure(env);
    assert.equal(await readiness(connect), "configuration");
  }
  assert.equal(attempts, 0);
});

const identity = { bound: true, restricted: true };
const installed = { empty: false, recognized: true, ledgers: "3" };
const history = configurationHistory.map(([version, name, checksum]) => ({
  version,
  name,
  checksum,
}));
const binding = { version: 1, original: true, owned: true };
const begin = ["BEGIN", "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"];

async function probe(...responses) {
  const events = [];
  let parameters;
  const state = await readiness(() => ({
    async connect() {
      events.push("connect");
      return {
        async query(sql, values) {
          if (!sql.startsWith("SELECT ")) {
            events.push(sql);
            return { rows: [] };
          }
          events.push("read");
          parameters ??= values;
          const next = responses.shift();
          if (next instanceof Error) throw next;
          return { rows: Array.isArray(next) ? next : [next] };
        },
        release(discard) {
          events.push(discard ? "discard" : "release");
        },
      };
    },
    async end() {
      events.push("end");
    },
  }));
  assert.deepEqual(parameters, ["shop-test", "runtime-user"]);
  assert.deepEqual(events.slice(0, 4), ["connect", ...begin, "read"]);
  assert.ok(events.slice(3, -3).every((event) => event === "read"));
  assert.deepEqual(events.slice(-2), ["discard", "end"]);
  assert.equal(responses.length, 0);
  return [state, events.at(-3)];
}

test("one read-only snapshot checks binding and role before inspecting installation markers", async () => {
  process.env.VERCEL = "1";
  process.env.VERCEL_ENV = "production";
  assert.deepEqual(await probe({ ...identity, bound: false }), ["target", "COMMIT"]);
  assert.deepEqual(await probe({ ...identity, restricted: false }), ["permissions", "COMMIT"]);
  assert.deepEqual(await probe(identity, { empty: true }), ["empty", "COMMIT"]);
  assert.deepEqual(await probe(identity, { recognized: false }), ["incompatible", "COMMIT"]);
  assert.deepEqual(await probe(identity, { ...installed, ledgers: "1" }), ["partial", "COMMIT"]);
});

test("a prefix, altered history, future settings and conflicting installation stay distinct", async () => {
  const check = async (...rows) => (await probe(identity, installed, ...rows))[0];
  assert.equal(await check(history.slice(0, 1)), "partial");
  assert.equal(await check([{ ...history[0], checksum: "wrong" }]), "drifted");
  assert.equal(await check([...history, { version: "004" }]), "incompatible");
  assert.equal(await check(history, { ...binding, version: 2 }), "incompatible");
  assert.equal(await check(history, { ...binding, original: false }), "target");
  assert.equal(await check(history, binding, []), "drifted");
  assert.equal(
    await check(history, binding, { revision: 1, snapshot: { name: "Synthetic Kitchen" } }),
    "drifted",
  );
});

test("driver failures roll back and expose only fixed operator guidance", async () => {
  for (const [code, expected] of [
    ["42501", "permissions"],
    ["42P01", "drifted"],
    ["42703", "incompatible"],
    ["ECONNRESET", "unavailable"],
    [undefined, "unavailable"],
  ]) {
    const failure = Object.assign(Error("Synthetic Kitchen " + runtime.DATABASE_URL), { code });
    assert.deepEqual(await probe(identity, installed, history, binding, failure), [
      expected,
      "ROLLBACK",
    ]);
  }
  let closed = false;
  assert.equal(
    await readiness(() => ({
      async connect() {
        throw Error(runtime.GITHUB_CLIENT_SECRET);
      },
      async end() {
        closed = true;
      },
    })),
    "unavailable",
  );
  assert.equal(closed, true);
  for (const value of [
    ...Object.values(runtime),
    "Synthetic Kitchen",
    "culina_config",
    "manager_accounts",
  ])
    assert.ok(!JSON.stringify(guidance).includes(value));
});
