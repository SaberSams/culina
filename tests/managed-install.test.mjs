import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { runManaged } from "../starter/scripts/managed-providers.mjs";

const sha = "a".repeat(64);
const host = "ep-example.c-2.us-west-2.aws.neon.tech";
const id = "00000000-0000-4000-8000-000000000001";

function rehearsal(t) {
  const env = {
    GITHUB_ACTIONS: "true",
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_RUN_ATTEMPT: "1",
    GITHUB_REF: "refs/heads/dev",
    GITHUB_SHA: sha,
    GITHUB_ACTOR_ID: "101",
    GITHUB_REPOSITORY_OWNER_ID: "101",
    GITHUB_REPOSITORY_ID: "17",
    CULINA_VERCEL_PROJECT: "https://vercel.com/my-team/food",
    CULINA_NEON_BRANCH: "https://console.neon.tech/app/projects/my-project/branches/br-shop",
    CULINA_NEON_API_KEY: "synthetic-neon",
    CULINA_VERCEL_TOKEN: "synthetic-vercel",
  };
  const project = {
    id: "prj_1",
    accountId: "team_1",
    name: "food",
    rootDirectory: "starter",
    link: { type: "github", repoId: 17, productionBranch: "dev" },
  };
  const release = { target: "production", state: "READY", createdAt: 20, gitSource: { sha } };
  const vars = ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"].map((key) => ({
    key,
    target: ["production"],
    createdAt: 1,
  }));
  vars.push({
    key: "DATABASE_URL_UNPOOLED",
    target: ["development"],
    configurationId: "integration",
  });
  const writes = [],
    calls = [],
    logs = [],
    operations = [];
  const ok = (data) => ({ ok: true, json: async () => data });
  const state = {
    env,
    project,
    release,
    vars,
    writes,
    calls,
    operations,
    logs,
    failAt: 0,
    suffix: "",
  };
  async function send(raw, init) {
    const url = new URL(raw);
    calls.push(url.pathname);
    assert.equal(init.redirect, "error");
    if (url.origin === "https://console.neon.tech") {
      assert.equal(init.headers.Authorization, "Bearer synthetic-neon");
      assert.equal(url.pathname, "/api/v2/projects/my-project/connection_uri");
      assert.equal(url.searchParams.get("pooled"), "false");
      assert.equal(url.searchParams.get("branch_id"), "br-shop");
      assert.equal(url.searchParams.get("database_name"), "neondb");
      const role = url.searchParams.get("role_name");
      return ok({
        uri: "postgresql://" + role + ":synthetic-" + role + "@" + host + "/neondb" + state.suffix,
      });
    }
    assert.equal(url.origin, "https://api.vercel.com");
    assert.equal(init.headers.Authorization, "Bearer synthetic-vercel");
    if (url.pathname === "/v9/projects/food") {
      assert.equal(url.search, "?slug=my-team");
      return ok(project);
    }
    assert.equal(url.searchParams.get("teamId"), "team_1");
    if (url.pathname === "/v7/deployments") return ok({ deployments: [release] });
    assert.equal(url.pathname, "/v10/projects/prj_1/env");
    assert.equal(url.searchParams.has("upsert"), false);
    if (init.method === "GET") {
      assert.equal(url.searchParams.get("decrypt"), "false");
      return ok({ envs: vars });
    }
    const { value, ...entry } = JSON.parse(init.body);
    writes.push({ value, ...entry });
    vars.push({ ...entry, updatedAt: 10 });
    if (state.failAt === writes.length) throw Error("synthetic-provider-secret " + value);
    return ok({ created: entry, failed: [] });
  }
  async function database(target, login, report, verify) {
    await login("neondb_owner");
    report("logins");
    const runtime = await login("culina_runtime_food");
    await login("culina_operator_food");
    report("verification");
    verify(id, runtime.href);
    operations.push(target.operation);
    report("ready");
    return { DATABASE_URL: runtime.href, CULINA_INSTALLATION_ID: id };
  }
  state.run = (operation) =>
    runManaged({ ...env, CULINA_OPERATION: operation }, database, send, (line) => logs.push(line));
  t.after(() => {
    assert.doesNotMatch(logs.join(" "), /synthetic|postgresql|ep-example|neondb_owner/);
    for (const write of writes) assert.ok(!logs.join(" ").includes(write.value));
  });
  return state;
}

test("managed check reads metadata only and deploys no settings", async (t) => {
  const s = rehearsal(t);
  assert.equal(await s.run("check"), true);
  assert.equal(s.calls.length, 3);
  assert.equal(s.operations.length, 0);
  assert.equal(s.writes.length, 0);
});

test("a lost response resumes without overwriting secrets or authorizing an owner", async (t) => {
  const s = rehearsal(t);
  s.failAt = 2;
  assert.equal(await s.run("install"), false);
  assert.match(s.logs.at(-1), /publish/);
  assert.equal(await s.run("authorize-owner"), false);
  assert.equal(await s.run("install"), true);
  assert.equal(await s.run("install"), true);
  assert.deepEqual(s.operations, ["install", "install", "install"]);
  assert.deepEqual(
    s.writes.map((w) => w.key),
    ["CULINA_INSTALLATION_ID", "SESSION_KEY", "DATABASE_URL"],
  );
  assert.match(s.writes[1].value, /^[0-9a-f]{64}$/);
  assert.equal(new URL(s.writes[2].value).search, "?sslmode=verify-full");
  for (const w of s.writes) {
    assert.deepEqual(w.target, ["production"]);
    assert.equal(w.type, "sensitive");
    assert.doesNotMatch(JSON.stringify(w), /neondb_owner|culina_operator|synthetic-(neon|vercel)/);
  }
});

test("authorization needs a fresh matching Production deployment and the original target", async (t) => {
  const s = rehearsal(t);
  assert.equal(await s.run("connect-existing"), true);
  for (const bad of [
    { createdAt: 3 },
    { state: "ERROR" },
    { target: "preview" },
    { readySubstate: "STAGED" },
    { gitSource: { sha: "bad" } },
  ]) {
    const before = { ...s.release };
    Object.assign(s.release, bad);
    assert.equal(await s.run("authorize-owner"), false);
    assert.match(s.logs.at(-1), /deployment/);
    for (const key of Object.keys(bad)) delete s.release[key];
    Object.assign(s.release, before);
  }
  assert.equal(await s.run("authorize-owner"), true);
  assert.equal(await s.run("upgrade"), true);
  s.vars.find((v) => v.key === "SESSION_KEY").comment += "stale";
  assert.equal(await s.run("authorize-owner"), false);
  assert.deepEqual(s.operations, ["connect-existing", "authorize-owner", "upgrade"]);
  assert.equal(s.writes.length, 3);
});

test("untrusted runs and ambiguous provider targets cannot reach credential APIs", async (t) => {
  for (const bad of [
    { GITHUB_ACTOR_ID: "202" },
    { GITHUB_REF: "refs/pull/7/merge" },
    { GITHUB_EVENT_NAME: "push" },
    { GITHUB_RUN_ATTEMPT: "2" },
    { CULINA_VERCEL_PROJECT: "https://vercel.com.example/team/app" },
    { CULINA_NEON_BRANCH: "example/../br-other" },
    { CULINA_DATABASE: "db?other" },
    { CULINA_NEON_API_KEY: "" },
  ]) {
    const s = rehearsal(t);
    Object.assign(s.env, bad);
    assert.equal(await s.run("install"), false);
    assert.equal(s.calls.length, 0);
  }
});

test("wrong Git source, disabled system metadata or conflicting credentials stop before Neon", async (t) => {
  for (const change of [
    (s) => (s.project.link.repoId = 123),
    (s) => (s.project.link.productionBranch = "main"),
    (s) => (s.project.rootDirectory = "apps/demo"),
    (s) => (s.project.autoExposeSystemEnvs = false),
    (s) => s.vars.shift(),
    (s) => s.vars[0].target.push("preview"),
    ...[
      "DATABASE_URL_UNPOOLED",
      "DB_POSTGRES_PASSWORD",
      "SESSION_KEY",
      "DATABASE_URL",
      "MIGRATION_DATABASE_URL",
      "CULINA_NEON_API_KEY",
    ].map((key) => (s) => s.vars.push({ key, target: ["production"] })),
  ]) {
    const s = rehearsal(t);
    change(s);
    assert.equal(await s.run("install"), false);
    assert.ok(s.calls.every((path) => !path.includes("connection_uri")));
    assert.equal(s.writes.length, 0);
  }
});

test("reject unsafe Neon transport options and changed bindings before publishing", async (t) => {
  const s = rehearsal(t);
  for (const suffix of ["?sslmode=disable", "?host=other", "?options=bad"]) {
    s.suffix = suffix;
    assert.equal(await s.run("install"), false);
  }
  assert.equal(s.writes.length, 0);
  s.suffix = "?sslmode=require";
  assert.equal(await s.run("install"), true);
  s.project.id = "prj_2";
  assert.equal(await s.run("install"), false);
  assert.equal(s.writes.length, 3);
});

test("workflow is dispatch-only, scoped and keeps provider keys out of Next and the demo", () => {
  const source = readFileSync(".github/workflows/managed-install.yml", "utf8");
  assert.ok(source.includes("on:\n  workflow_dispatch:"));
  assert.match(source, /environment: culina-production/);
  assert.doesNotMatch(source, /pull_request|push:|write:|upload-artifact/);
  assert.ok(source.indexOf("secrets.") > source.indexOf("npm run build"));
  for (const key of [
    "CULINA_NEON_API_KEY",
    "CULINA_VERCEL_TOKEN",
    "CULINA_NEON_CLIENT_SECRET",
    "CULINA_VERCEL_CLIENT_SECRET",
  ]) {
    for (const script of ["starter/scripts/vercel-build.ts", "apps/demo/vercel-build.mjs"]) {
      const r = spawnSync(process.execPath, ["--experimental-strip-types", script], {
        encoding: "utf8",
        env: {
          VERCEL: "1",
          VERCEL_ENV: "production",
          VERCEL_PROJECT_PRODUCTION_URL: "example.org",
          [key]: "synthetic-key",
        },
      });
      assert.equal(r.status, 1);
      assert.doesNotMatch(r.stderr, /synthetic-key/);
    }
  }
});
