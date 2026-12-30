import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import test from "node:test";
import { installer } from "../installer/server.mjs";
import { operate } from "../installer/operate.mjs";
import { cloneDetails, githubApp, verifyProject } from "../installer/providers.mjs";

const origin = "https://install.example";
const config = {
  origin,
  revision: "a".repeat(64),
  vercel: { id: "oac_test", slug: "culina", secret: "private-vercel" },
  neon: { id: "neon", secret: "private-neon" },
};
const host = "bakery.vercel.app";
const sha = "b".repeat(40);
const appId = "Iv1.abcdefghi";
const integration = "icfg_123";
const ok = (data) => ({ ok: true, json: async () => data });
const body = (req) => JSON.parse(req.body);
const owner = { login: "cook", id: 45, type: "User" };
const role = "culina_runtime_example";
const id = "00000000-0000-4000-8000-000000000001";

function providers() {
  const production = {
    id: "dpl_1",
    alias: [host],
    target: "production",
    readyState: "READY",
    meta: { githubCommitSha: sha },
  };
  const app = {
    id: "prj_A",
    name: "culina-shop",
    accountId: "team_A",
    createdAt: Date.now(),
    targets: { production },
    link: { type: "github", org: "cook", repo: "bread", repoId: 93, productionBranch: "main" },
  };
  const vars = [],
    operations = [],
    writes = [];
  const state = { app, vars, operations, writes, production, fail: false, grants: 0, created: 0 };
  async function send(url, req) {
    assert.equal(req.redirect, "error");
    const { origin, pathname, searchParams } = new URL(url);
    if (origin === "https://api.github.com") {
      assert.equal(pathname, "/app-manifests/manifest-code/conversions");
      return ok({
        name: app.name,
        owner,
        client_id: appId,
        client_secret: "private-application-secret",
        external_url: "https://" + host,
        pem: "private-key",
      });
    }
    if (origin === "https://oauth2.neon.tech") {
      assert.equal(req.body.get("code"), "neon-code");
      return ok({ access_token: "private-neon-token" });
    }
    if (origin === "https://console.neon.tech") {
      assert.equal(req.headers.Authorization, "Bearer private-neon-token");
      if (pathname.endsWith("/organizations"))
        return ok({ organizations: [{ id: "org-a", name: "Willow <&> Pantry" }] });
      if (pathname.endsWith("/projects")) {
        if (req.method === "POST") {
          state.created++;
          assert.equal(body(req).project.org_id, "org-a");
          if (state.lostCreate) throw Error("private-neon");
          return ok({ project: { org_id: "org-a", id: "my-project" } });
        }
        return ok({ projects: [{ id: "my-project", org_id: "org-a", name: "Willow <script>" }] });
      }
      if (pathname.endsWith("/branches"))
        return ok({
          branches: [{ default: true, project_id: "my-project", id: state.branch ?? "br-main" }],
        });
      assert.equal(pathname, "/api/v2/projects/my-project/connection_uri");
      assert.equal(searchParams.get("branch_id"), "br-main");
      assert.equal(searchParams.get("pooled"), "false");
      const name = searchParams.get("role_name");
      return ok({
        uri: "postgresql://" + name + ":private-db@ep-example.c-2.us-west-2.aws.neon.tech/neondb",
      });
    }
    assert.equal(origin, "https://api.vercel.com");
    if (pathname === "/v2/oauth/access_token") {
      state.grants++;
      if (req.body.get("code") === "vercel-code")
        return ok({ installation_id: integration, user_id: "U", team_id: "team_A" });
      assert.equal(req.body.get("grant_type"), "client_credentials");
      assert.equal(req.body.get("installation_id"), integration);
      return ok({
        installation_id: integration,
        access_token: "private-vercel-token",
        team_id: "team_A",
        expires_in: 3600,
      });
    }
    assert.equal(req.headers.Authorization, "Bearer private-vercel-token");
    assert.equal(searchParams.get("teamId"), "team_A");
    if (req.method !== "GET") writes.push(pathname);
    if (pathname === "/v9/projects/" + app.name) return ok(app);
    if (pathname === "/v9/projects/prj_A") {
      assert.equal(req.method, "PATCH");
      Object.assign(app, body(req));
      return ok(app);
    }
    if (pathname === "/v10/projects/prj_A/env") {
      if (req.method === "GET") {
        assert.equal(searchParams.get("decrypt"), "false");
        return ok({ envs: vars });
      }
      assert.equal(searchParams.has("upsert"), false);
      const { value, ...entry } = body(req);
      assert.ok(value);
      assert.doesNotMatch(value, /neondb_owner|private-(neon|vercel)|culina_operator/);
      assert.deepEqual(entry.target, ["production"]);
      assert.equal(entry.type, "sensitive");
      assert.ok(!vars.some((v) => v.key === entry.key));
      vars.push({ ...entry, configurationId: integration, createdAt: 5 });
      if (state.fail && vars.length === 4) throw Error("private-deployment");
      return ok({ created: entry });
    }
    if (pathname === "/v13/deployments") {
      assert.equal(body(req).target, "production");
      assert.deepEqual(body(req).gitSource, { type: "github", repoId: 93, ref: "main", sha });
      return ok({ id: "dpl_2" });
    }
    if (pathname === "/v13/deployments/dpl_2") {
      if (state.ready) production.id = "dpl_2";
      return ok({
        ...production,
        id: "dpl_2",
        readyState: state.ready ? "READY" : "BUILDING",
        projectId: app.id,
      });
    }
    assert.equal(pathname, "/v7/deployments");
    return ok({
      deployments: [{ ...production, uid: production.id, state: "READY", createdAt: 10 }],
    });
  }
  async function database(target, login, report, verify) {
    assert.equal(target.owner, "45");
    assert.equal(target.repo, "93");
    assert.equal(target.branch, "br-main");
    const runtime = await login(role);
    verify(id, runtime.href);
    operations.push(target.operation);
    return { DATABASE_URL: runtime.href, CULINA_INSTALLATION_ID: id };
  }
  return Object.assign(state, { send, database });
}

function jobFor(p) {
  return {
    started: Date.now(),
    access: { token: "private-vercel-token", accountId: "team_A", integration },
    auth: { owner: "45", client: appId, secret: "private-application-secret" },
    token: "private-neon-token",
    host,
    site: p.app.name,
    account: "cook",
    repoName: "bread",
    org: "org-a",
    project: "my-project",
    branch: "br-main",
  };
}

test("the initial clone serves only a static holding page", () => {
  const cfg = JSON.parse(readFileSync("vercel.json"));
  assert.equal(cfg.outputDirectory, "installer/welcome");
  assert.equal(cfg.framework, null);
  assert.equal(cfg.installCommand, "node --version");
  assert.equal(cfg.buildCommand, "node --version");
  assert.doesNotMatch(
    readFileSync(cfg.outputDirectory + "/index.html", "utf8"),
    /<script|<form|\/auth\/|postgresql:/,
  );
});

test("a new project, owner and database are locked before the first write", async () => {
  const p = providers(),
    job = jobFor(p);
  job.target = await verifyProject(p.send, job);
  const operateNow = () => operate(job, p.database, () => {}, p.send);
  for (const bad of [
    { account: "another" },
    { host: "other.vercel.app" },
    { site: "old" },
    { started: Date.now() + 100000 },
  ]) {
    await assert.rejects(verifyProject(p.send, { ...job, ...bad }));
  }
  await assert.rejects(githubApp(p.send, { ...job, account: "another" }, "manifest-code"));
  await assert.rejects(operate({ ...job, branch: "br-other" }, p.database, () => {}, p.send));
  p.production.meta.githubCommitSha = "c".repeat(40);
  await assert.rejects(operateNow());
  p.production.meta.githubCommitSha = sha;
  p.vars.push({ key: "DATABASE_URL", target: ["preview"] });
  await assert.rejects(operateNow());
  assert.deepEqual(p.writes, []);
  assert.equal(p.created, 0);
  assert.throws(() =>
    cloneDetails(
      new URLSearchParams({
        "project-name": p.app.name,
        "deployment-url": "bakery.vercel.app.attacker.test",
        "repository-url": "https://github.com/cook/bread",
      }),
      p.app.name,
    ),
  );
});

test("retries recognize their own sensitive settings and refuse a different release", async () => {
  const p = providers(),
    job = jobFor(p);
  job.target = await verifyProject(p.send, job);
  const start = () => operate(job, p.database, (data) => Object.assign(job, data), p.send);
  p.fail = true;
  await assert.rejects(start());
  assert.equal(p.vars.length, 4);
  await start();
  assert.equal(p.vars.length, 6);
  assert.equal(job.deployment, "dpl_2");
  await assert.rejects(start());
  assert.deepEqual(p.operations, ["install", "install"]);
  p.production.id = job.deployment;
  await start();
  assert.equal(p.operations.at(-1), "authorize-owner");
  p.vars[0].configurationId = "icfg_other";
  await assert.rejects(start());
});

test("a lost Neon create response cannot create a second paid project", async () => {
  const p = providers(),
    job = jobFor(p);
  job.target = await verifyProject(p.send, job);
  delete job.project;
  p.lostCreate = true;
  const start = () => operate(job, p.database, (data) => Object.assign(job, data), p.send);
  await assert.rejects(start());
  await assert.rejects(start());
  assert.equal(p.created, 1);
  assert.equal(p.writes.length, 0);
});

for (const choice of ["new", "my-project"])
  test("owner can deploy from a browser with a " + choice + " database", async (t) => {
    const p = providers();
    let time = Date.now();
    const server = installer(config, {
      now: () => time,
      send: p.send,
      worker: (job, report) => operate(job, p.database, report, p.send),
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const base = "http://127.0.0.1:" + server.address().port;
    let cookie = "";
    async function visit(path = "/", args, expected = args ? 303 : 200, source = origin) {
      const res = await fetch(base + path, {
        method: args ? "POST" : "GET",
        headers: { cookie, origin: source },
        redirect: "manual",
        body: args && new URLSearchParams(args),
      });
      const html = await res.text();
      assert.equal(res.status, expected, path + " " + html.slice(0, 100));
      assert.match(res.headers.get("cache-control"), /no-store/);
      assert.doesNotMatch(
        html,
        /private-(application|db|neon|vercel|key)|postgresql:|neondb_owner|<script>/,
      );
      const set = res.headers.get("set-cookie");
      if (set) {
        assert.match(set, /Secure; HttpOnly; SameSite=Lax/);
        cookie = set.split(";")[0];
      }
      return res.headers.get("location") ?? html;
    }
    const proof = (html) => html.match(/name="proof" value="(\w+)"/)[1];
    assert.match(await visit(), /Deploy with Vercel/);
    await visit("/start", { action: "start" }, 400, "https://foreign.example");
    const link = new URL(await visit("/start", { action: "start" }));
    const params = link.searchParams;
    assert.equal(link.origin, "https://vercel.com");
    assert.equal(
      params.get("repository-url"),
      "https://github.com/SaberSams/culina/tree/" + config.revision,
    );
    assert.equal(params.get("developer-id"), config.vercel.id);
    p.app.name = params.get("project-name");
    const back = new URL(params.get("redirect-url"));
    assert.equal(back.origin, origin);
    const values = new URLSearchParams({
      "project-name": p.app.name,
      "repository-url": "https://github.com/cook/bread",
      "deployment-url": host,
    });
    const callback = back.pathname + "?" + values;
    await visit(callback, undefined, 303);
    await visit(callback, undefined, 400);
    const before = proof(await visit());
    await visit("/vercel?code=vercel-code&state=wrong", undefined, 400);
    await visit("/vercel?code=vercel-code&state=" + before + "&state=" + before, undefined, 400);
    assert.equal(p.grants, 0);
    await visit("/vercel?code=vercel-code&state=" + before, undefined, 303);
    assert.equal(p.grants, 2);
    const neon = proof(await visit());
    await visit("/neon?error=access_denied&state=" + neon, undefined, 303);
    await visit("/neon?code=neon-code&state=" + neon, undefined, 400);
    await visit("/neon?code=neon-code&state=" + proof(await visit()), undefined, 303);
    const selection = await visit();
    assert.match(selection, /Willow &lt;script&gt;/);
    const select = { proof: proof(selection), action: "database", choice };
    await visit("/next", { ...select, choice: "anothers-project" }, 400);
    await visit("/next", select);
    await visit("/next", select, 400);
    const github = await visit();
    assert.match(github, /bakery\.vercel\.app\/auth\/callback/);
    await visit("/github?code=manifest-code&state=" + proof(github), undefined, 303);
    const confirm = { proof: proof(await visit()), action: "confirm" };
    await visit("/next", confirm, 400);
    await visit("/next", { ...confirm, choice: "confirm", owner: "999" }, 400);
    assert.equal(p.writes.length, 0);
    await visit("/next", { ...confirm, choice: "confirm" });
    assert.match(await visit(), /Building your site/);
    assert.equal(p.created, choice === "new" ? 1 : 0);
    assert.deepEqual(p.operations, ["install"]);
    assert.equal(p.app.rootDirectory, "starter");
    assert.equal(p.app.sourceFilesOutsideRootDirectory, true);
    assert.deepEqual(
      p.vars.map((v) => v.key),
      [
        "APP_ORIGIN",
        "GITHUB_CLIENT_ID",
        "GITHUB_CLIENT_SECRET",
        "CULINA_INSTALLATION_ID",
        "SESSION_KEY",
        "DATABASE_URL",
      ],
    );
    p.ready = true;
    const authorize = { proof: proof(await visit()), action: "authorize" };
    await visit("/next", authorize);
    assert.match(await visit(), /https:\/\/bakery\.vercel\.app\/auth\/login/);
    await visit("/next", authorize, 400);
    assert.deepEqual(p.operations, ["install", "authorize-owner"]);
    time += 46 * 60000;
    assert.match(await visit(), /Deploy with Vercel/);
  });
