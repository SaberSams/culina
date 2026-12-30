import sharp from "sharp";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "pg";
import { dedicatedClient } from "@sabersams/culina-db";
import { initialize, initializeModules, provision } from "@sabersams/culina-db/migrations";
import {
  browserCheck,
  checkSemantics,
  checkSkip,
  keyPress,
  reviewWidths,
  until,
} from "../reference/browser.mjs";
import { exportStarter } from "./create-starter.mjs";
import { checkOnboarding, checkSetupDenied } from "./check-onboarding.mjs";
import {
  operator as providerSettings,
  directHost,
  registeredCallback,
} from "../tests/fixtures/providers.mjs";

const port = Number(process.env.CULINA_CI_PORT);
assert.ok(
  Number.isInteger(port) && port > 0 && port <= 65535,
  "Explicit disposable CI PostgreSQL service required",
);
const service = {
  host: "127.0.0.1",
  port,
  user: "postgres",
  database: "culina_ci",
  password: "disposable-ci",
  statement_timeout: 15000,
};
const admin = new Client(service);
const direct = process.argv[2] === "--platform";
assert.ok(process.argv.length === 2 || (direct && process.argv.length === 3));
const directory = direct ? null : mkdtempSync(join(tmpdir(), "culina-starter-"));
const app = direct ? resolve("starter") : join(directory, "app");
if (direct) {
  // Next and the operator CLI read local files even after the environment is sanitized.
  const overrides = readdirSync(app).filter((f) => /^\.env($|\.)/.test(f) && f !== ".env.example");
  assert.equal(overrides.length, 0, "Run platform smoke in a clean checkout without env files");
}
const nonce = randomBytes(6).toString("hex");
const profiles = [
  {
    name: "Willow Kitchen",
    accent: "#146452",
    ingredient: "Rolled oats",
    product: "Oat bites",
    market: "Maple Market",
    owner: "101",
  },
  {
    name: "Cedar Bakery",
    accent: "#803456",
    ingredient: "Bread flour",
    product: "Cedar rolls",
    market: "Cedar Fair",
    owner: "202",
  },
];
const provisioned = [];
const children = [];
const envBase = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };
for (const key of Object.keys(envBase)) {
  if (
    /^(DATABASE_URL|MIGRATION_DATABASE_URL|OWNER_GITHUB_ID|APP_ORIGIN|GITHUB_CLIENT_ID|GITHUB_CLIENT_SECRET|SESSION_KEY|ALLOW_SYNTHETIC_SEED|CULINA_INSTALLATION_ID|CULINA_DEV_|BUSINESS_|SAMPLE_|STOCK_|RECIPE_CATEGORY|VERCEL|NODE_OPTIONS)/.test(
      key,
    )
  )
    delete envBase[key];
}
const run = (args, env = envBase) =>
  execFileSync("npm", args, { cwd: app, env, stdio: "inherit", timeout: 240000 });
const freePort = async () => {
  const server = createServer();
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const result = server.address().port;
  await new Promise((ok) => server.close(ok));
  return result;
};
function connection(user, password, name) {
  return "postgresql://" + user + ":" + password + "@127.0.0.1:" + port + "/" + name;
}
function cookie(response, name) {
  const value = response.headers.getSetCookie().find((raw) => raw.startsWith(name + "="));
  assert.ok(value, "Missing cookie " + name);
  return value.split(";")[0];
}
function expectReadiness(env, state, claimOnly = false) {
  const result = spawnSync(
    process.execPath,
    [
      "--no-warnings",
      "--experimental-strip-types",
      "scripts/readiness.ts",
      ...(claimOnly ? ["--claim"] : []),
    ],
    { cwd: app, env, encoding: "utf8", timeout: 30000 },
  );
  assert.ifError(result.error);
  const output = (result.stdout + result.stderr).trim();
  const actual = /^Culina readiness \[([a-z]+)\] [^\r\n]+$/.exec(output)?.[1];
  assert.equal(actual, state, `Expected readiness [${state}], got [${actual ?? "invalid output"}]`);
  const allowed = state === (claimOnly ? "claim" : "ready");
  assert.equal(result.status, allowed ? 0 : 1);
  assert.equal(allowed ? result.stderr : result.stdout, "");
  const url = new URL(env.DATABASE_URL);
  for (const privateValue of [
    env.SESSION_KEY,
    env.CULINA_INSTALLATION_ID,
    env.GITHUB_CLIENT_SECRET,
    env.BUSINESS_NAME,
    url.username,
    url.password,
    url.pathname.slice(1),
    "culina_config",
    "manager_accounts",
    "operations.",
    "public.",
  ])
    assert.ok(!output.includes(privateValue), "Readiness leaked installation details");
}

async function verifyReadiness(op, runtime, env) {
  // Require successful probes even when the database itself defaults every new lease to read-only.
  await admin.query("ALTER ROLE " + runtime + " SET default_transaction_read_only=on");
  try {
    expectReadiness(env, "ready");
    expectReadiness({ ...env, VERCEL: "1", VERCEL_ENV: "preview" }, "deployment");
    const offline = new URL(env.DATABASE_URL);
    offline.port = String(await freePort());
    expectReadiness({ ...env, DATABASE_URL: offline.href }, "unavailable");
    const scenarios = [
      [
        "permissions",
        "GRANT CREATE ON SCHEMA public TO " + runtime,
        "REVOKE CREATE ON SCHEMA public FROM " + runtime,
      ],
      [
        "permissions",
        "GRANT UPDATE(role) ON manager_accounts TO " + runtime,
        "REVOKE UPDATE(role) ON manager_accounts FROM " + runtime,
      ],
      [
        "permissions",
        "REVOKE INSERT ON recipe_cards FROM " + runtime,
        "GRANT INSERT ON recipe_cards TO " + runtime,
      ],
      [
        "drifted",
        "UPDATE culina_config.module_activation SET enabled=false WHERE module='catalog'",
        "UPDATE culina_config.module_activation SET enabled=true WHERE module='catalog'",
      ],
      [
        "incompatible",
        "INSERT INTO culina_config.schema_migrations(version,name,checksum) VALUES ('999','future','synthetic')",
        "DELETE FROM culina_config.schema_migrations WHERE version='999'",
      ],
      [
        "owner",
        "UPDATE manager_accounts SET active=false WHERE role='owner'",
        "UPDATE manager_accounts SET active=true WHERE role='owner'",
      ],
    ];
    for (const [state, change, restore] of scenarios) {
      await op.query(change);
      try {
        expectReadiness(env, state);
      } finally {
        await op.query(restore);
      }
    }
    expectReadiness(env, "ready");
    console.log(
      "Read-only readiness, permission changes, activation drift, compatibility and redaction passed.",
    );
  } finally {
    await admin.query("ALTER ROLE " + runtime + " RESET default_transaction_read_only");
  }
}

function rejectSetup(env, command, ...flags) {
  const result = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", "scripts/database.ts", command, ...flags],
    { cwd: app, env, encoding: "utf8", timeout: 30000 },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.ok(
    result.stdout === "" &&
      /^(Culina database operation failed\.|Explicit legacy settings import required\.)/.test(
        result.stderr,
      ),
  );
  for (const value of [
    env.DATABASE_URL,
    env.MIGRATION_DATABASE_URL,
    env.CULINA_INSTALLATION_ID,
    env.BUSINESS_NAME,
    env.SESSION_KEY,
  ])
    assert.ok(!result.stderr.includes(value), "Setup leaked installation data");
}

async function rehearseSetup(op, operator, runtime, env, runtimeEnv) {
  const interrupt = (stage) =>
    execFileSync(
      process.execPath,
      ["--experimental-strip-types", resolve("tests/fixtures/starter-setup.mjs"), stage],
      { cwd: app, env, stdio: "inherit", timeout: 45000 },
    );
  const stage = async () =>
    (await op.query("SELECT stage FROM culina_setup.installation")).rows[0].stage;
  const wrong = { ...env, CULINA_INSTALLATION_ID: randomUUID() };
  await admin.query("ALTER ROLE " + operator + " CREATEDB");
  try {
    rejectSetup(env, "init");
  } finally {
    await admin.query("ALTER ROLE " + operator + " NOCREATEDB");
  }
  await op.query("GRANT CREATE ON SCHEMA public TO " + runtime);
  try {
    rejectSetup(env, "init");
  } finally {
    await op.query("REVOKE CREATE ON SCHEMA public FROM " + runtime);
  }
  assert.deepEqual(
    (
      await op.query(
        "SELECT to_regnamespace('culina_setup') AS setup,to_regclass('public.culina_schema_migrations') AS core",
      )
    ).rows,
    [{ setup: null, core: null }],
  );

  interrupt("core");
  assert.equal(await stage(), "core");
  expectReadiness(runtimeEnv, "partial");
  await op.query("GRANT UPDATE ON ALL SEQUENCES IN SCHEMA public TO " + runtime);
  try {
    rejectSetup(env, "init");
    assert.equal(await stage(), "core");
  } finally {
    await op.query("REVOKE UPDATE ON ALL SEQUENCES IN SCHEMA public FROM " + runtime);
  }
  rejectSetup(wrong, "init");
  rejectSetup({ ...env, OWNER_GITHUB_ID: "98765" }, "init");
  rejectSetup({ ...env, BUSINESS_NAME: "Other fixture" }, "init");
  rejectSetup(env, "upgrade");
  interrupt("backout");
  assert.equal(await stage(), "core");
  assert.equal(
    (await op.query("SELECT to_regnamespace('culina_config') AS existing")).rows[0].existing,
    null,
  );
  assert.equal((await op.query("SELECT 1 FROM manager_accounts")).rowCount, 0);

  interrupt("configured");
  assert.equal(await stage(), "configured");
  expectReadiness(runtimeEnv, "partial");
  interrupt("installed");
  assert.equal(await stage(), "installed");
  expectReadiness(runtimeEnv, "partial");
  await op.query("REVOKE INSERT ON recipe_cards FROM " + runtime);
  try {
    rejectSetup(env, "init");
  } finally {
    await op.query("GRANT INSERT ON recipe_cards TO " + runtime);
  }
  assert.equal(await stage(), "installed");
  interrupt("ready");
  assert.equal(await stage(), "ready");
  expectReadiness(runtimeEnv, "claim");
  expectReadiness(runtimeEnv, "claim", true);
  rejectSetup(env, "upgrade");
  rejectSetup(wrong, "authorize-owner");
  rejectSetup({ ...env, OWNER_GITHUB_ID: "98765" }, "authorize-owner");
  expectReadiness(
    { ...runtimeEnv, CULINA_INSTALLATION_ID: wrong.CULINA_INSTALLATION_ID },
    "target",
  );
  const reader = new Client({ connectionString: runtimeEnv.DATABASE_URL });
  await reader.connect();
  try {
    await assert.rejects(reader.query("UPDATE culina_setup.installation SET stage='core'"), {
      code: "42501",
    });
    await assert.rejects(reader.query("SELECT * FROM culina_setup.owner_claims"), {
      code: "42501",
    });
    await assert.rejects(reader.query("UPDATE culina_setup.installation SET claim_id=NULL"), {
      code: "42501",
    });
    await assert.rejects(reader.query("SELECT initial_owner FROM culina_setup.installation"), {
      code: "42501",
    });
  } finally {
    await reader.end();
  }
  await op.query(
    "INSERT INTO culina_setup.schema_migrations(version,name,checksum) VALUES ('999','future','synthetic')",
  );
  try {
    rejectSetup(env, "upgrade");
  } finally {
    await op.query("DELETE FROM culina_setup.schema_migrations WHERE version='999'");
  }
  assert.equal(await stage(), "ready");
  assert.equal((await op.query("SELECT 1 FROM manager_accounts")).rowCount, 0);
  for (const relation of [
    "culina_setup.installation",
    "culina_config.configuration_audit",
    "culina_stock_location",
  ])
    assert.equal((await op.query("SELECT 1 FROM " + relation)).rowCount, 1);
  console.log(
    "Setup resumed after each commit. Concurrent retries, failed commit, target, grants and owner checks passed.",
  );
}

async function verifyClaim(op, env, runtimeEnv, { get, beginLogin, login, denied }) {
  const issue = () => run(["run", "db:authorize-owner"], env);
  const refused = (response) => denied(response, "membership", /no active membership/);
  const empty = async () => {
    assert.equal((await op.query("SELECT 1 FROM manager_accounts")).rowCount, 0);
    assert.equal(
      (await op.query("SELECT 1 FROM culina_setup.owner_claims WHERE consumed_at IS NOT NULL"))
        .rowCount,
      0,
    );
  };
  const page = await get("/");
  assert.ok(!(await page.text()).includes(env.BUSINESS_NAME));
  await refused(await login("owner-code"));
  const tooEarly = await beginLogin();
  issue();
  await refused(await tooEarly("owner-code"));
  await refused(await login("outsider-code"));
  await denied(await login(null), "oauth", /GitHub sign-in did not finish/);
  await empty();
  await denied(await login("owner-code", true), "oauth", /GitHub sign-in did not finish/);
  const superseded = await beginLogin();
  issue();
  await refused(await superseded("owner-code"));
  const expired = await beginLogin();
  await op.query(`UPDATE culina_setup.owner_claims SET issued_at=clock_timestamp()-interval '20 minutes',
    expires_at=clock_timestamp()-interval '1 minute' WHERE revoked_at IS NULL`);
  await refused(await expired("owner-code"));
  await empty();
  issue();
  const reader = new Client({ connectionString: runtimeEnv.DATABASE_URL });
  await reader.connect();
  try {
    const claim = (await reader.query("SELECT claim_id FROM culina_setup.installation")).rows[0]
      .claim_id;
    const other = await reader.query("SELECT culina_setup.accept_owner($1,$2,$3) AS accepted", [
      randomUUID(),
      claim,
      env.OWNER_GITHUB_ID,
    ]);
    assert.deepEqual(other.rows, [{ accepted: false }]);
  } finally {
    await reader.end();
  }
  // A conflicting account that appeared after issuance must survive untouched.
  await op.query("INSERT INTO manager_accounts(github_id,role,active) VALUES($1,'manager',false)", [
    env.OWNER_GITHUB_ID,
  ]);
  try {
    await refused(await login("owner-code"));
    rejectSetup(env, "authorize-owner");
    assert.deepEqual((await op.query("SELECT role,active FROM manager_accounts")).rows, [
      { role: "manager", active: false },
    ]);
  } finally {
    await op.query("DELETE FROM manager_accounts WHERE github_id=$1 AND NOT active", [
      env.OWNER_GITHUB_ID,
    ]);
  }
  await empty();
  run(["run", "db:init"], env);
  const finish = await beginLogin();
  const competing = await beginLogin();
  const attempts = await Promise.all([finish("owner-code"), competing("owner-code")]);
  const wins = attempts.filter(
    (r) => r.headers.get("location") === env.APP_ORIGIN + "/admin/setup",
  );
  assert.equal(wins.length, 1);
  cookie(wins[0], "culina-session");
  await refused(attempts.find((r) => r !== wins[0]));
  await refused(await finish("owner-code"));
  await refused(await competing("owner-code"));
  assert.deepEqual((await op.query("SELECT github_id,role,active FROM manager_accounts")).rows, [
    { github_id: env.OWNER_GITHUB_ID, role: "owner", active: true },
  ]);
  assert.deepEqual(
    (
      await op.query(
        `SELECT count(revoked_at)::int AS revoked, count(consumed_at)::int AS consumed,
      bool_and(issued_by=current_user AND subject=$1) AS audited FROM culina_setup.owner_claims`,
        [env.OWNER_GITHUB_ID],
      )
    ).rows,
    [{ revoked: 2, consumed: 1, audited: true }],
  );
  expectReadiness(runtimeEnv, "ready", true);
  await op.query("UPDATE manager_accounts SET active=false WHERE role='owner'");
  try {
    rejectSetup(env, "init");
    rejectSetup(env, "authorize-owner");
    await refused(await login("owner-code"));
    await refused(await finish("owner-code"));
    assert.equal((await op.query("SELECT 1 FROM manager_accounts WHERE active")).rowCount, 0);
  } finally {
    await op.query("UPDATE manager_accounts SET active=true WHERE role='owner'");
  }
  console.log(
    "First owner verified. Rotation, expiry, wrong identities and targets, concurrency, replay and disabled membership passed.",
  );
}

async function setup(profile, index) {
  const name = "starter_" + nonce + "_" + index;
  const operator = name + "_op",
    runtime = name + "_rt";
  const opPassword = randomBytes(16).toString("hex"),
    rtPassword = randomBytes(16).toString("hex");
  // Identifiers and passwords are generated locally and restricted to alphanumeric/underscore.
  const entry = { name, operator, runtime };
  provisioned.push(entry);
  await admin.query("CREATE ROLE " + operator + " LOGIN PASSWORD '" + opPassword + "'");
  await admin.query("CREATE ROLE " + runtime + " LOGIN PASSWORD '" + rtPassword + "'");
  // Exercise both local ownership and the narrower grants on a provider-owned database.
  await admin.query("CREATE DATABASE " + name + (index === 0 ? " OWNER " + operator : ""));
  await admin.query("REVOKE CONNECT ON DATABASE " + name + " FROM PUBLIC");
  await admin.query("GRANT CONNECT ON DATABASE " + name + " TO " + runtime);
  if (index !== 0) {
    await admin.query("GRANT CONNECT, CREATE ON DATABASE " + name + " TO " + operator);
    const owner = new Client({ ...service, database: name });
    await owner.connect();
    try {
      await owner.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
      await owner.query("GRANT CREATE ON SCHEMA public TO " + operator);
      await owner.query("GRANT USAGE ON SCHEMA public TO " + operator + " WITH GRANT OPTION");
    } finally {
      await owner.end();
    }
  }
  const env = {
    ...envBase,
    CULINA_INSTALLATION_ID: randomUUID(),
    APP_ORIGIN: "http://127.0.0.1:" + (await freePort()),
    BUSINESS_NAME: profile.name,
    BUSINESS_ACCENT: profile.accent,
    BUSINESS_DESCRIPTION: "Fictional starter profile",
    SAMPLE_PRODUCT: profile.product,
    SAMPLE_INGREDIENT: profile.ingredient,
    SAMPLE_MARKET: profile.market,
    SAMPLE_DATE: "2032-05-01",
    OWNER_GITHUB_ID: profile.owner,
    DATABASE_URL: connection(runtime, rtPassword, name),
    MIGRATION_DATABASE_URL: connection(operator, opPassword, name),
    SESSION_KEY: randomBytes(32).toString("hex"),
    GITHUB_CLIENT_ID: "synthetic_client",
    GITHUB_CLIENT_SECRET: randomBytes(32).toString("hex"),
  };
  const op = new Client({ connectionString: env.MIGRATION_DATABASE_URL });
  const runtimeEnv = { ...env };
  delete runtimeEnv.MIGRATION_DATABASE_URL;
  delete runtimeEnv.OWNER_GITHUB_ID;
  // The host must ignore stale preferences even when it starts before the operator finishes.
  const stale = { BUSINESS_NAME: "Ignored legacy name", STOCK_LOCATION: "other" };
  // Only the test provider sees this fixture identity.
  const child = spawn(
    process.execPath,
    [
      "--import",
      resolve("tests/fixtures/starter-provider.mjs"),
      createRequire(join(app, "package.json")).resolve("next/dist/bin/next"),
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      new URL(env.APP_ORIGIN).port,
    ],
    {
      cwd: app,
      env: { ...runtimeEnv, ...stale, CULINA_TEST_OWNER: profile.owner },
      stdio: "inherit",
    },
  );
  children.push(child);
  const get = (path, session = "") =>
    fetch(env.APP_ORIGIN + path, {
      headers: session ? { cookie: session } : {},
      redirect: "manual",
    });
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      assert.equal((await get("/admin/sign-in")).status, 200);
      ready = true;
      break;
    } catch {
      if (child.exitCode !== null) break;
      await delay(250);
    }
  }
  assert.ok(ready, "Starter did not start");
  async function beginLogin() {
    const begin = await get("/auth/login");
    const stateCookie = cookie(begin, "culina-state");
    assert.match(begin.headers.getSetCookie()[0], /HttpOnly/i);
    assert.match(begin.headers.getSetCookie()[0], /SameSite=lax/i);
    const query = new URL(begin.headers.get("location")).searchParams;
    assert.equal(query.get("redirect_uri"), env.APP_ORIGIN + "/auth/callback");
    assert.ok(!query.has("claim") && !query.has("owner"));
    const state = query.get("state");
    assert.equal(query.get("code_challenge_method"), "S256");
    const challenge = query.get("code_challenge");
    assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
    return (code, wrongState = false) =>
      get(
        "/auth/callback?" +
          new URLSearchParams(
            code === null
              ? { error: "access_denied", error_description: "provider-fixture", state }
              : { code: code + "." + challenge, state: wrongState ? "wrong" : state },
          ),
        stateCookie,
      );
  }
  async function login(code, wrongState = false) {
    return (await beginLogin())(code, wrongState);
  }
  async function denied(response, reason, message) {
    const path = "/admin/sign-in?denied=1&reason=" + reason;
    assert.equal(response.headers.get("location"), env.APP_ORIGIN + path);
    assert.equal(response.status, 303);
    assert.match(response.headers.getSetCookie().join(";"), /culina-state=;.*Max-Age=0/i);
    assert.ok(!response.headers.getSetCookie().some((raw) => raw.startsWith("culina-session=")));
    assert.match(await (await get(path)).text(), message);
  }
  expectReadiness(runtimeEnv, "empty");
  await op.connect();
  try {
    if (index === 0) {
      await rehearseSetup(op, operator, runtime, env, runtimeEnv);
      run(["run", "db:init"], env);
      await verifyClaim(op, env, runtimeEnv, { get, beginLogin, login, denied });
      await verifyReadiness(op, runtime, runtimeEnv);
    } else {
      // Rehearse the upgrade from the previous environment-only platform.
      const db = dedicatedClient({
        exec: (sql) => op.query(sql),
        query: (sql, args) => op.query(sql, args),
      });
      await initialize(db, { kind: "fresh", runtimeRole: runtime });
      expectReadiness(runtimeEnv, "partial");
      await provision(db, {
        locationId: "prep",
        locationName: "Prep room",
        ownerGithubId: profile.owner,
      });
      await initializeModules(db, {
        locationId: "prep",
        schema: "operations",
        modules: ["overview", "production"],
      });
      await op.query("INSERT INTO locations(id,name) VALUES ('past','Historical location')");
      const operatorEnv = { ...env };
      delete operatorEnv.OWNER_GITHUB_ID;
      assert.throws(() => run(["run", "db:upgrade"], operatorEnv));
      rejectSetup(operatorEnv, "upgrade", "--import-settings");
      rejectSetup(operatorEnv, "upgrade", "--bind-installation");
      assert.equal(
        (await op.query("SELECT to_regnamespace('culina_setup') AS existing")).rows[0].existing,
        null,
      );
      run(["run", "db:upgrade", "--", "--bind-installation", "--import-settings"], operatorEnv);
      assert.deepEqual((await op.query("SELECT name FROM locations WHERE id='past'")).rows, [
        { name: "Historical location" },
      ]);
    }
    rejectSetup(env, "authorize-owner");
    const res = await op.query(
      "SELECT has_column_privilege($1,'manager_accounts','role','UPDATE') AS role_write, has_column_privilege($1,'manager_accounts','created_at','UPDATE') AS lock_column, has_table_privilege($1,'culina_schema_migrations','INSERT') AS ledger_write, has_schema_privilege($1,'public','CREATE') AS schema_create",
      [runtime],
    );
    assert.deepEqual(res.rows, [
      { role_write: false, lock_column: true, ledger_write: false, schema_create: false },
    ]);
  } finally {
    await op.end();
  }
  // Neither an explicit retry nor a runtime environment can replace the saved profile.
  Object.assign(env, stale);
  rejectSetup({ ...env, CULINA_INSTALLATION_ID: randomUUID() }, "upgrade");
  run(["run", "db:upgrade", "--", "--import-settings"], env);
  run(["run", "db:upgrade"], env);
  Object.assign(runtimeEnv, stale);
  run(["run", "check:startup"], runtimeEnv);
  run(["run", "db:sample"], { ...env, ALLOW_SYNTHETIC_SEED: "yes" });
  assert.throws(() => run(["run", "db:sample"], { ...env, ALLOW_SYNTHETIC_SEED: "yes" }));
  execFileSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--conditions=react-server",
      resolve("tests/fixtures/starter-storage.mjs"),
      runtime,
      profile.owner,
    ],
    { cwd: app, env: runtimeEnv, stdio: "inherit", timeout: 30000 },
  );
  assert.equal((await get("/")).status, 200);
  const unauthenticated = await get("/admin/overview");
  assert.equal(unauthenticated.status, 404);
  assert.equal((await get("/admin")).headers.get("location"), "/admin/sign-in");
  await denied(await login("owner-code", true), "oauth", /GitHub sign-in did not finish/);
  await denied(await login("outsider-code"), "membership", /no active membership/);
  const permissions = new Client({ connectionString: env.MIGRATION_DATABASE_URL });
  await permissions.connect();
  try {
    await permissions.query("REVOKE SELECT ON manager_accounts FROM " + runtime);
    await denied(await login("owner-code"), "database", /could not check membership/);
  } finally {
    await permissions.query("GRANT SELECT ON manager_accounts TO " + runtime);
    await permissions.end();
  }
  const accepted = await login("owner-code");
  assert.equal(accepted.headers.get("location"), env.APP_ORIGIN + "/admin");
  const session = cookie(accepted, "culina-session");
  assert.ok(!session.includes("synthetic_owner_token"));
  assert.equal((await get("/admin/overview", session + "forged")).status, 404);
  const second = cookie(await login("owner-code"), "culina-session");
  return { ...entry, env, session, second, login, get, opConnection: env.MIGRATION_DATABASE_URL };
}
function luminance(rgb) {
  const [r, g, b] = rgb
    .match(/\d+/g)
    .map((n) => +n / 255)
    .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}
async function checkContrast(evaluate) {
  const colors =
    await evaluate(`[".storefront",".store-button",".website-preview",".owner-settings button",".culina-navigation",".culina-navigation [aria-current]", "#feedback"].flatMap(selector=>{
    const node=document.querySelector(selector);
    if(!node)return [];
    const style=getComputedStyle(node);
    return [[style.color,style.backgroundColor]];
  })`);
  for (const pair of colors) {
    const values = pair.map(luminance);
    assert.ok(
      (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05) >= 4.5,
      "Foreground and background contrast",
    );
  }
}
async function checkLayout(item, storefront, branded = false) {
  const chrome =
    process.env.CULINA_CHROME || (process.env.GITHUB_ACTIONS === "true" ? "google-chrome" : "");
  if (!chrome) return;
  const url = item.env.APP_ORIGIN;
  if (!storefront) {
    await browserCheck(
      url,
      ["admin/settings", "admin/sign-in?denied=1"],
      async ({ call, evaluate, target }) => {
        await checkSemantics({ call, evaluate, target });
        await checkContrast(evaluate);
        const signIn = target.includes("sign-in");
        assert.ok(
          await evaluate(
            signIn
              ? '!!document.querySelector("[role=alert]")'
              : '!document.querySelector("form") && document.querySelector("h1").textContent==="Settings unavailable"',
          ),
        );
        await keyPress(call, "Tab");
        assert.ok(
          await evaluate(
            'document.activeElement.matches(".store-button:focus-visible") && document.activeElement.getBoundingClientRect().height>=44',
          ),
        );
      },
      { chrome, storefront: true, widths: reviewWidths, reducedMotion: true },
    );
  }
  const paths = storefront
    ? ["", "menu", "schedule"]
    : [
        "admin/overview",
        "admin/production",
        "admin/settings",
        "admin/settings/website",
        "admin/settings?result=saved#feedback",
        "admin/settings?result=conflict#feedback",
        "admin/settings?result=last#feedback",
      ];
  const prepare = async (call) => {
    const [name, value] = item.session.split("=");
    const cookie = await call("Network.setCookie", { url, name, value, httpOnly: true });
    assert.ok(cookie.success);
  };
  await browserCheck(
    url,
    paths,
    async ({ call, evaluate, target }) => {
      await checkSemantics({ call, evaluate, target });
      await checkContrast(evaluate);
      assert.ok(
        await evaluate('document.title && document.title !== "Food business"'),
        target + " route title",
      );
      const links = await evaluate(
        '[...document.querySelectorAll(".store-nav a, .culina-navigation a")].map(a=>({path:a.pathname,width:a.getBoundingClientRect().width,height:a.getBoundingClientRect().height}))',
      );
      assert.ok(
        links.every((link) => link.width >= 44 && link.height >= 44),
        target + " navigation touch targets",
      );
      if (target.includes("/admin/settings")) {
        assert.ok(
          await evaluate(
            'Array.from(document.querySelectorAll(".owner-settings button,.owner-settings select,.owner-settings .choice,.owner-settings a")).every(e=>e.getBoundingClientRect().height>=44)',
          ),
        );
        if (target.includes("result=")) {
          const role = target.includes("result=saved") ? "status" : "alert";
          assert.equal(
            await evaluate('document.querySelector("#feedback")?.getAttribute("role")'),
            role,
          );
          await until(
            () => evaluate('document.activeElement.id==="feedback"'),
            "feedback focus",
            15,
          );
          return;
        }
        await checkSkip({ call, evaluate }, ".culina-skip");
        if (target.endsWith("/admin/settings")) {
          assert.ok(
            await evaluate(`(() => {
            const labels = [...document.querySelectorAll('input[name=confirm]')].map(n=>n.labels[0].textContent.trim());
            return labels.length>3 && new Set(labels).size===labels.length;
          })()`),
          );
          await keyPress(call, "Tab");
          assert.equal(await evaluate("document.activeElement.hash"), "#profile");
          await keyPress(call, "Enter");
          await until(() => evaluate('document.activeElement.id==="profile"'), "profile jump", 15);
          await keyPress(call, "Tab");
          assert.equal(await evaluate("document.activeElement.name"), "name");
        }
        return;
      }
      if (target.endsWith("/admin/overview"))
        assert.ok(
          await evaluate(
            `document.querySelector('.admin-top a[href="/admin/settings"]').getBoundingClientRect().height>=44`,
          ),
        );
      const hrefs = links.map((link) => link.path);
      if (storefront) {
        assert.deepEqual(hrefs, ["/", "/menu", "/schedule", "/admin"]);
        if (branded) {
          const images = await evaluate(
            'Array.from(document.querySelectorAll(".storefront img"),n=>n.naturalWidth>0 && !!n.alt)',
          );
          assert.deepEqual(images, new URL(target).pathname === "/" ? [true, true] : [true]);
          assert.ok(
            await evaluate(
              'getComputedStyle(document.querySelector(".storefront h1")).fontFamily.includes("Georgia")',
            ),
          );
        }
      } else {
        assert.ok(hrefs.includes("/admin/production") && hrefs.includes("/admin/overview"));
        assert.ok(
          hrefs.every((path) =>
            ["/admin/overview", "/admin/recipes", "/admin/production"].includes(path),
          ),
        );
        assert.equal(
          await evaluate('document.querySelector(".culina-navigation [aria-current=page]").href'),
          target,
        );
      }
      await checkSkip({ call, evaluate }, storefront ? ".store-skip" : ".culina-skip");
    },
    {
      chrome,
      storefront,
      prepare: storefront ? undefined : prepare,
      widths: reviewWidths,
      reducedMotion: true,
    },
  );
}

async function checkHiddenStores(item, profile) {
  for (const path of [
    "/admin/catalog",
    "/admin/costing",
    "/admin/inventory",
    "/admin/settings/pages",
  ]) {
    assert.equal((await item.get(path, item.session)).status, 404, path);
  }
  const production = await item.get("/admin/production", item.session);
  assert.equal(production.status, 200);
  const html = await production.text();
  assert.ok(html.includes(profile.product) && html.includes(profile.market));
  const home = await item.get("/");
  assert.equal(home.status, 200);
  assert.doesNotMatch(await home.text(), /href="\/(menu|schedule)"/);
  for (const path of ["/menu", "/schedule"]) {
    const response = await item.get(path);
    assert.equal(response.status, 404);
    const page = await response.text();
    assert.ok(!page.includes(profile.product) && !page.includes(profile.market), path);
  }

  const { readConfiguration, editConfiguration } = await import(
    pathToFileURL(join(app, "lib/configuration.ts")).href
  );
  const client = new Client({ connectionString: item.env.DATABASE_URL });
  await client.connect();
  try {
    const { revision, settings } = await readConfiguration(client);
    assert.equal(revision, 2);
    const { rows } = await client.query(
      "SELECT snapshot->'enabledModules' AS modules FROM culina_config.configuration_audit WHERE revision=1",
    );
    const result = await editConfiguration(
      {
        db: dedicatedClient({
          exec: (sql) => client.query(sql),
          query: (sql, args) => client.query(sql, args),
        }),
        verifySession: async () => ({ provider: "github", subject: profile.owner }),
        invalidate: async () => assert.equal((await readConfiguration(client)).revision, 3),
      },
      revision,
      { ...settings, enabledModules: rows[0].modules },
    );
    assert.deepEqual(result, { revision: 3, refreshed: true });
  } finally {
    await client.end();
  }
}

async function checkBranding(item, other, post) {
  const png = await sharp({
    create: { width: 120, height: 60, channels: 3, background: "#225566" },
  })
    .png()
    .toBuffer();
  async function form(kind) {
    const html = await (await item.get("/admin/settings", item.second)).text();
    const section = html.split('name="kind" value="' + kind + '"')[1]?.split("</form>")[0];
    assert.ok(section, kind);
    const body = kind.startsWith("remove-") ? new URLSearchParams() : new FormData();
    body.set("kind", kind);
    for (const key of ["revision", "proof"]) {
      const value = section.split('name="' + key + '" value="')[1]?.split('"')[0];
      assert.ok(value, key);
      body.set(key, value);
    }
    body.set("confirm", "yes");
    if (body instanceof FormData) {
      body.set("image", new Blob([png], { type: "image/png" }), "never-public.png");
      body.set("alt", "Blue bowl on a white counter");
    }
    return body;
  }
  const logo = await form("logo");
  assert.equal((await post(logo, other.env.APP_ORIGIN)).status, 403);
  assert.equal((await post(logo, item.env.APP_ORIGIN, other.session)).status, 403);
  assert.match((await post(logo)).headers.get("location"), /result=saved/);
  assert.match((await post(logo)).headers.get("location"), /result=conflict/);
  const home = async () => (await item.get("/")).text();
  const html = await home();
  assert.ok(html.includes('data-heading="serif"') && html.includes('data-paper="white"'));
  assert.ok(
    html.includes('alt="Blue bowl on a white counter"') && !html.includes("never-public.png"),
  );
  const path = html.match(/src="(\/brand\/[a-f0-9-]{36})"/)?.[1];
  assert.ok(path);
  const response = await item.get(path);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).format, "webp");
  assert.equal((await other.get(path)).status, 404);
  assert.equal((await item.get(path + "?role=owner")).status, 404);
  const bad = await form("logo");
  bad.set("image", new Blob(["not a PNG"], { type: "image/png" }), "invalid.png");
  assert.match((await post(bad)).headers.get("location"), /result=image/);
  assert.equal((await item.get(path)).status, 200);
  assert.match((await post(await form("hero"))).headers.get("location"), /result=saved/);
  assert.equal((await home()).match(/src="\/brand\//g)?.length, 2);
  await checkLayout(item, true, true);
  return async function removeImages() {
    assert.match((await post(await form("remove-logo"))).headers.get("location"), /result=saved/);
    assert.equal((await item.get(path)).status, 404);
    assert.equal((await home()).match(/src="\/brand\//g)?.length, 1);
    assert.match((await post(await form("remove-hero"))).headers.get("location"), /result=saved/);
    assert.ok(!(await home()).includes("/brand/"));
    console.log("Branding, bounded uploads, isolated WebP delivery and removal passed.");
  };
}

async function ownerForm(item, path, kind) {
  const response = await item.get(path, item.second);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const html = await response.text();
  const section = html.split('name="kind" value="' + kind + '"')[1]?.split("</form>")[0];
  assert.ok(section, kind);
  const data = new URLSearchParams({ kind, confirm: "yes" });
  for (const key of kind === "preset" ? ["revision", "proof", "preset"] : ["revision", "proof"]) {
    const value = section.split('name="' + key + '" value="')[1]?.split('"')[0];
    assert.ok(value, key);
    data.set(key, value);
  }
  return data;
}

async function checkThemes(item, other, post, profile) {
  const path = "/admin/settings/themes?preview=";
  const presets = ["food-truck", "bakery", "restaurant", "cafe", "market-vendor"];
  const url = item.env.APP_ORIGIN;
  const home = "Draft for " + profile.name;
  // Preserve the other installation's saved choice across every preview and save.
  const otherTheme = async () => {
    const response = await other.get("/");
    assert.equal(response.status, 200);
    const id = (await response.text()).match(/data-preset="([a-z-]+)"/)?.[1];
    assert.ok(id && ["classic", ...presets].includes(id));
    return id;
  };
  const prior = await otherTheme();
  const settings = await (await item.get("/admin/settings", item.session)).text();
  for (const id of presets) assert.ok(settings.includes('href="' + path + id + '"'));
  for (const session of ["", other.session])
    assert.equal((await item.get(path + "bakery", session)).status, 404);
  for (const invalid of ["constructor", "cafe&preview=bakery", "cafe&page=admin", "cafe&draft=1"])
    assert.equal((await item.get(path + invalid, item.session)).status, 404);
  assert.ok((await (await item.get("/?preview=bakery")).text()).includes('data-preset="classic"'));
  const chrome =
    process.env.CULINA_CHROME || (process.env.GITHUB_ACTIONS === "true" ? "google-chrome" : "");
  if (chrome && profile === profiles[0]) {
    const prepare = async (call) => {
      const [name, value] = item.session.split("=");
      assert.ok((await call("Network.setCookie", { name, value, url, httpOnly: true })).success);
    };
    await browserCheck(
      url,
      [...presets, "classic"].flatMap((id) =>
        ["home", "menu", "schedule"].map((page) => path.slice(1) + id + "&page=" + page),
      ),
      async ({ evaluate, call, target }) => {
        const query = new URL(target).searchParams;
        const preset = query.get("preview");
        const page = query.get("page");
        await checkSemantics({ call, evaluate, target });
        assert.equal(
          await evaluate('document.querySelector(".storefront").dataset.preset'),
          preset,
        );
        assert.equal(
          await evaluate('document.querySelector(".store-brand").textContent.length'),
          100,
        );
        assert.equal(
          await evaluate('document.querySelector("main h1").textContent'),
          page === "home" ? home : page === "menu" ? "Menu" : "Upcoming markets",
        );
        assert.ok(
          await evaluate(`[...document.querySelectorAll(".storefront img")].filter(i=>i.naturalWidth && i.alt).length===${page === "home" ? 2 : 1} &&
        [...document.querySelectorAll(".website-preview a,.website-preview .choice,.website-preview button,.store-nav a")].every(n=>n.getBoundingClientRect().height>=44)`),
        );
        await checkContrast(evaluate);
        const controls = preset === "classic" ? ["a"] : ["a", "input[name=confirm]", "button"];
        for (const control of controls) {
          await keyPress(call, "Tab");
          assert.ok(
            await evaluate(
              'document.activeElement.matches(".website-preview ' + control + ':focus-visible")',
            ),
            control,
          );
        }
        await checkSkip({ call, evaluate }, ".store-skip");
        if (page === "home") {
          await keyPress(call, "Tab");
          assert.ok(
            await evaluate(
              'document.activeElement.matches(".store-hero .store-button:focus-visible")',
            ),
          );
        }
      },
      { chrome, storefront: true, prepare, widths: reviewWidths, reducedMotion: true },
    );
    console.log(
      "Accessibility matrix passed for six themes across home, menu and schedule at five widths.",
    );
  }
  const first = await ownerForm(item, path + "bakery", "preset");
  assert.equal((await post(first, other.env.APP_ORIGIN)).status, 403);
  assert.equal((await post(first, url, other.session)).status, 403);
  const forged = new URLSearchParams(first);
  forged.set("preset", "restaurant");
  assert.match((await post(forged)).headers.get("location"), /result=invalid/);
  for (const id of ["bakery", "cafe", "classic"]) {
    const form = await ownerForm(item, path + id, "preset");
    assert.equal(form.get("preset"), id);
    const preview = await (await item.get(path + id, item.second)).text();
    assert.ok(preview.includes(home) && preview.includes('href="' + path + id + '&amp;page=menu"'));
    for (const [page, marker] of [
      ["menu", profile.product],
      ["schedule", profile.market],
    ]) {
      const html = await (await item.get(path + id + "&page=" + page, item.session)).text();
      assert.ok(html.includes(marker) && html.includes('data-preset="' + id + '"'));
    }
    assert.match((await post(form)).headers.get("location"), /result=saved/);
    assert.match((await post(form)).headers.get("location"), /result=conflict/);
    for (const [page, marker] of [
      ["/", home],
      ["/menu", profile.product],
      ["/schedule", profile.market],
    ]) {
      const html = await (await item.get(page)).text();
      assert.ok(html.includes(marker) && html.includes('data-preset="' + id + '"'));
      assert.ok(
        html.includes('data-paper="white" data-heading="serif"') &&
          html.includes('alt="Blue bowl on a white counter"'),
      );
      assert.ok(!html.includes("Private theme preview"));
    }
    assert.equal(await otherTheme(), prior);
  }
  console.log(
    "Verified five theme previews, signed switches, preserved branding, isolated public pages and Classic reset.",
  );
}

async function checkPages(item, other, post, profile) {
  const editor = "/admin/settings/pages";
  const preview = editor + "?preview=";
  const form = (kind) =>
    ownerForm(item, kind === "pages-publish" ? preview + "home" : editor, kind);
  const read = async (path, session = "", host = item) => {
    const response = await host.get(path, session);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("cache-control"), /no-store/);
    return response.text();
  };
  const links = (html) => [...html.matchAll(/href="\/(menu|schedule)"/g)].map((m) => m[1]);
  const otherLinks = links(await read("/", "", other));
  const draft = async (destinations) => {
    const data = await form("pages-draft");
    data.set("destinations", destinations);
    data.set("menuOrder", "category");
    data.set("marketDates", "next");
    return data;
  };
  const change = async (data, result = "result=saved") => {
    const response = await post(data);
    assert.equal(response.status, 303);
    assert.ok(response.headers.get("location").includes(editor + "?" + result), result);
  };
  assert.ok((await read("/admin/settings", item.session)).includes('href="' + editor + '"'));
  const first = await draft("schedule,menu");
  assert.equal((await post(first, other.env.APP_ORIGIN)).status, 403);
  assert.equal((await post(first, item.env.APP_ORIGIN, other.session)).status, 403);
  await change(first, "preview=home");
  await change(first, "result=conflict");
  for (const session of ["", other.session])
    assert.equal((await item.get(preview + "menu", session)).status, 404);
  assert.equal((await item.get(preview + "home&role=owner", item.session)).status, 404);
  assert.deepEqual(links(await read("/?preview=home")), ["menu", "schedule", "menu", "schedule"]);
  const home = await read(preview + "home", item.second);
  assert.ok(home.includes("Private page preview") && !home.includes("Draft for " + profile.name));
  assert.ok(home.includes('href="' + preview + 'schedule"'));
  for (const [page, name] of [
    ["menu", profile.product],
    ["schedule", profile.market],
  ]) {
    const html = await read(preview + page, item.second);
    assert.ok(html.includes(name) && !html.includes("Synthetic recipe for testing"));
  }
  const publish = await form("pages-publish");
  const forged = new URLSearchParams(publish);
  forged.set("destinations", "home");
  await change(forged, "result=invalid");
  await change(publish);
  await change(publish, "result=conflict");
  assert.deepEqual(links(await read("/")), ["schedule", "menu", "schedule", "menu"]);
  for (const path of ["/menu", "/schedule"])
    assert.deepEqual(links(await read(path)), ["schedule", "menu"]);
  if (profile === profiles[0]) await checkPageKeyboard(item);
  await change(await draft("schedule"), "preview=home");
  assert.equal((await item.get(preview + "menu", item.session)).status, 404);
  assert.ok((await read("/menu")).includes(profile.product));
  await change(await form("pages-publish"));
  assert.deepEqual(links(await read("/")), ["schedule", "schedule"]);
  assert.equal(
    (await item.get("/admin/settings/themes?preview=cafe&page=menu", item.session)).status,
    404,
  );
  assert.equal((await item.get("/menu?preview=menu")).status, 404);
  assert.ok((await read("/schedule")).includes(profile.market));
  await change(await form("pages-withdraw"));
  assert.deepEqual(links(await read("/")), []);
  for (const path of ["/menu", "/schedule"]) {
    const response = await item.get(path);
    assert.equal(response.status, 404);
    const html = await response.text();
    assert.ok(!html.includes(profile.product) && !html.includes(profile.market));
  }
  assert.ok((await read(preview + "schedule", item.second)).includes(profile.market));
  assert.deepEqual(links(await read("/", "", other)), otherLinks);
  console.log("Verified page drafts, publication order, hidden URLs, withdrawal and isolation.");
}

async function checkPageKeyboard(item) {
  const chrome =
    process.env.CULINA_CHROME || (process.env.GITHUB_ACTIONS === "true" ? "google-chrome" : "");
  if (!chrome) return;
  const url = item.env.APP_ORIGIN;
  const prepare = async (call) => {
    const [name, value] = item.session.split("=");
    assert.ok((await call("Network.setCookie", { name, value, url, httpOnly: true })).success);
  };
  await browserCheck(
    url,
    ["admin/settings/pages"],
    async ({ evaluate, call, target }) => {
      await checkSemantics({ call, evaluate, target });
      await checkContrast(evaluate);
      await checkSkip({ call, evaluate }, ".culina-skip");
      assert.ok(
        await evaluate(`[...document.querySelectorAll(".owner-settings select, .owner-settings button")]
      .every(n => n.getBoundingClientRect().height >= 44 && (n.labels?.length || n.textContent))`),
      );
      await evaluate('document.querySelector("select[name=destinations]").focus()');
      for (const name of ["menuOrder", "marketDates"]) {
        await keyPress(call, "Tab");
        assert.equal(await evaluate('document.querySelector("select:focus-visible")?.name'), name);
      }
      await keyPress(call, "Tab");
      assert.ok(
        await evaluate('document.activeElement.matches(".owner-settings button:focus-visible")'),
      );
      await keyPress(call, "Tab", true);
      assert.equal(await evaluate("document.activeElement.name"), "marketDates");
    },
    { chrome, prepare, widths: reviewWidths, reducedMotion: true },
  );
  await browserCheck(
    url,
    ["", "menu", "schedule"],
    async ({ evaluate, call, target }) => {
      const path = new URL(target).pathname;
      assert.equal(
        await evaluate('document.querySelector(".store-nav [aria-current=page]").pathname'),
        path,
      );
      const order = ["/", "/schedule", "/menu", "/admin"];
      if (path === "/") order.push("/schedule", "/menu");
      await keyPress(call, "Tab");
      assert.ok(await evaluate('document.activeElement.matches(".store-skip:focus-visible")'));
      for (const expected of order) {
        await keyPress(call, "Tab");
        assert.equal(
          await evaluate('document.querySelector("a:focus-visible")?.pathname'),
          expected,
        );
      }
    },
    { chrome, storefront: true, widths: reviewWidths, reducedMotion: true },
  );
}

async function checkWebsite(item, other, post, profile) {
  const editor = "/admin/settings/website";
  const preview = editor + "?preview=1";
  const marker = "Draft for " + profile.name;
  const home = async (host = item, path = "/") => (await host.get(path)).text();
  const form = (kind) => ownerForm(item, kind === "publish" ? preview : editor, kind);
  const draft = await form("draft");
  for (const [name, value] of Object.entries({
    headline: marker,
    description: "Evening service",
    email: "service@example.test",
    phone: "+15555550123",
    address: "10 River Road",
    locations: "West Hall\r\nMill Square",
    instagram: "https://instagram.com/example",
    facebook: "",
    timeZone: "America/Los_Angeles",
    Monday: "",
    Tuesday: "",
    Wednesday: "",
    Thursday: "",
    Friday: "",
    Saturday: "",
    Sunday: "22:00-02:00",
  }))
    draft.set(name, value);
  assert.equal((await post(draft, other.env.APP_ORIGIN)).status, 403);
  assert.match((await post(draft)).headers.get("location"), /website\?preview=1/);
  assert.match((await post(draft)).headers.get("location"), /result=conflict/);
  for (const session of ["", other.session])
    assert.equal((await item.get(preview, session)).status, 404);
  assert.equal((await item.get(editor + "?role=owner", item.session)).status, 404);
  assert.ok((await (await item.get(preview, item.session)).text()).includes(marker));
  assert.ok(!(await home()).includes(marker));
  assert.ok(
    !(
      await (await item.get("/admin/settings/themes?preview=bakery", item.session)).text()
    ).includes(marker),
  );
  assert.ok(!(await home(item, "/?preview=1")).includes(marker));
  const publish = await form("publish");
  assert.match((await post(publish)).headers.get("location"), /result=saved/);
  assert.match((await post(publish)).headers.get("location"), /result=conflict/);
  const html = await home();
  for (const value of [
    marker,
    "22:00–24:00",
    "00:00–02:00",
    "Mill Square",
    "https://www.instagram.com/example",
    "service@example.test",
  ])
    assert.ok(html.includes(value), value);
  assert.ok(!(await home(other)).includes(marker));
  for (const path of ["/menu", "/schedule"]) assert.ok(!(await home(item, path)).includes(marker));
  const chrome =
    process.env.CULINA_CHROME || (process.env.GITHUB_ACTIONS === "true" ? "google-chrome" : "");
  if (chrome && profile === profiles[0]) {
    const url = item.env.APP_ORIGIN;
    const prepare = async (call) => {
      const [name, value] = item.session.split("=");
      assert.ok((await call("Network.setCookie", { name, value, url, httpOnly: true })).success);
    };
    await browserCheck(
      url,
      [preview.slice(1), ""],
      async ({ evaluate, target, call }) => {
        await checkSemantics({ call, evaluate, target });
        assert.ok(
          await evaluate(
            'document.querySelector(".store-visit").textContent.includes("Mill Square")',
          ),
        );
        const privateView = target.includes("preview=");
        assert.equal(await evaluate('!!document.querySelector(".website-preview")'), privateView);
        await keyPress(call, "Tab");
        assert.ok(
          await evaluate(
            privateView
              ? 'document.activeElement.matches(".website-preview a:focus-visible")'
              : 'document.activeElement.matches(".store-skip:focus-visible")',
          ),
        );
      },
      { chrome, storefront: true, prepare, widths: reviewWidths, reducedMotion: true },
    );
  }
  await checkThemes(item, other, post, profile);
  assert.match((await post(await form("withdraw"))).headers.get("location"), /result=saved/);
  assert.ok(!(await home()).includes(marker));
  assert.ok((await (await item.get(preview, item.second)).text()).includes(marker));
  console.log("Private website preview, publication, isolation and withdrawal passed.");
}

async function checkOwners(item, other, profile, op) {
  const path = "/admin/settings";
  const url = item.env.APP_ORIGIN;
  const post = (body, origin = url, session = item.session) =>
    fetch(url + path + "/save", {
      method: "POST",
      redirect: "manual",
      headers: { origin, cookie: session },
      body,
    });
  for (const session of ["", other.session]) {
    assert.equal((await item.get(path, session)).status, 404);
    assert.equal((await post(new URLSearchParams(), url, session)).status, 403);
  }
  const overview = await (await item.get("/admin/overview", item.session)).text();
  assert.ok(overview.includes('href="/admin/settings"'));
  const html = await (await item.get(path, item.session)).text();
  for (const secret of [
    item.env.SESSION_KEY,
    item.env.DATABASE_URL,
    item.env.GITHUB_CLIENT_SECRET,
    "synthetic_owner_token",
  ])
    assert.ok(!html.includes(secret));
  const proof = html.match(/name="proof" value="([a-f0-9]{64})"/)?.[1];
  assert.ok(proof, "profile form proof");
  const body = new URLSearchParams({
    kind: "profile",
    revision: "3",
    proof,
    confirm: "yes",
    name:
      profile === profiles[0] ? ("New " + profile.name).padEnd(100, "W") : "New " + profile.name,
    timeZone: "UTC",
    locale: "en-US",
    accent: "#146452",
    sidebar: "#173730",
    email: "",
    phone: "",
    address: "",
    businessType: "other",
    preferredUnits: "metric",
    paper: "white",
    heading: "serif",
  });
  assert.equal((await post(body, other.env.APP_ORIGIN)).status, 403);
  body.set("role", "owner");
  assert.match((await post(body)).headers.get("location"), /result=invalid/);
  body.delete("role");
  assert.match((await post(body)).headers.get("location"), /result=saved/);
  assert.match((await post(body)).headers.get("location"), /result=conflict/);
  for (const [route, session] of [
    ["/", ""],
    [path, item.second],
    ["/admin/overview", item.second],
  ])
    assert.ok(
      (await (await item.get(route, session)).text()).includes("New " + profile.name),
      route,
    );
  const removeImages = await checkBranding(item, other, post);
  await checkWebsite(item, other, post, profile);
  await removeImages();
  await checkPages(item, other, post, profile);
  const clients = [
    new Client({ connectionString: item.env.DATABASE_URL }),
    new Client({ connectionString: item.env.DATABASE_URL }),
  ];
  try {
    await Promise.all(clients.map((c) => c.connect()));
    const change = async (i, args) =>
      (
        await clients[i].query(
          "SELECT culina_config.change_access($1,$2,$3,$4,$5,$6) AS result",
          args,
        )
      ).rows[0].result;
    const addProof = Array.from(html.matchAll(/name="proof" value="([a-f0-9]{64})"/g)).at(-1)?.[1];
    assert.ok(addProof);
    const add = new URLSearchParams({
      kind: "add",
      revision: "0",
      proof: addProof,
      confirm: "yes",
      target: "999999",
      targetRole: "owner",
      status: "active",
    });
    assert.match((await post(add)).headers.get("location"), /result=saved/);
    const invited = cookie(await item.login("outsider-code"), "culina-session");
    assert.equal((await item.get(path, invited)).status, 200);
    assert.match((await post(add)).headers.get("location"), /result=conflict/);
    const results = await Promise.all([
      change(0, [profile.owner, profile.owner, "manager", true, 1, false]),
      change(1, ["999999", "999999", "owner", false, 1, false]),
    ]);
    assert.deepEqual(results.sort(), ["conflict", "saved"]);
    const remaining = (
      await op.query("SELECT github_id FROM manager_accounts WHERE active AND role='owner'")
    ).rows;
    assert.equal(remaining.length, 1);
    const id = remaining[0].github_id;
    const removed = id === profile.owner ? invited : item.second;
    assert.equal((await item.get(path, removed)).status, 404);
    assert.equal((await post(new FormData(), url, removed)).status, 403);
    assert.equal((await post(add, url, removed)).status, 403);
    assert.equal(await change(0, [id, id, "employee", false, 2, false]), "last");
    assert.equal(await change(0, [id, profile.owner, "owner", true, 2, false]), "saved");
    assert.equal((await op.query("SELECT * FROM culina_config.access_audit")).rowCount, 3);
  } finally {
    await Promise.all(clients.map((c) => c.end()));
  }
  return post;
}

function installExport() {
  exportStarter(app);
  assert.equal(readFileSync(join(app, "LICENSE"), "utf8"), readFileSync("LICENSE", "utf8"));
  const deployment = JSON.parse(readFileSync(join(app, "vercel.json"), "utf8"));
  assert.equal(deployment.framework, "nextjs");
  assert.equal(
    deployment.installCommand,
    "npm ci --include=dev --ignore-scripts --no-audit --no-fund",
  );
  assert.equal(
    deployment.buildCommand,
    "node --experimental-strip-types scripts/vercel-build.ts && npm run build",
  );
  if (process.env.CULINA_STARTER_ARCHIVE)
    execFileSync("tar", ["-czf", process.env.CULINA_STARTER_ARCHIVE, "-C", app, "."]);
  run(["ci", "--include=dev", "--ignore-scripts", "--no-audit", "--no-fund"]);
  const manifest = JSON.parse(readFileSync(join(app, "package-lock.json"), "utf8"));
  const localPackages = Object.entries(manifest.packages).filter(([key]) =>
    key.startsWith("node_modules/@sabersams/culina-"),
  );
  assert.equal(localPackages.length, 9);
  for (const [, pkg] of localPackages) {
    assert.match(pkg.resolved, /^file:culina-packages\//);
    assert.match(pkg.integrity, /^sha512-/);
  }
}

try {
  await admin.connect();
  if (!direct) installExport();
  run(["run", "typecheck"]);
  execFileSync(
    process.execPath,
    ["--experimental-strip-types", resolve("tests/fixtures/neon-bootstrap.mjs")],
    {
      cwd: app,
      env: envBase,
      stdio: "inherit",
      timeout: 60000,
    },
  );
  run(["run", "check:providers", "--", directHost, registeredCallback], {
    ...envBase,
    ...providerSettings,
  });
  // Build without production secrets or database access.
  const buildEnv = {
    ...envBase,
    VERCEL: "1",
    VERCEL_ENV: "production",
    VERCEL_PROJECT_PRODUCTION_URL: "starter.example",
  };
  execFileSync(process.execPath, ["--experimental-strip-types", "scripts/vercel-build.ts"], {
    cwd: app,
    env: buildEnv,
  });
  run(["run", "build"], buildEnv);
  const versionArgs = ["--experimental-strip-types", "scripts/version.ts"];
  const version = execFileSync(process.execPath, versionArgs, {
    cwd: app,
    env: envBase,
    encoding: "utf8",
  }).trim();
  assert.ok(version);
  const installations = [];
  for (let i = 0; i < profiles.length; i++) installations.push(await setup(profiles[i], i));
  function scan(dir) {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) scan(path);
      else if (entry.endsWith(".js")) {
        const data = readFileSync(path, "utf8");
        for (const { env } of installations)
          for (const secret of [env.SESSION_KEY, env.GITHUB_CLIENT_SECRET, env.DATABASE_URL])
            assert.ok(!data.includes(secret), "Secret leaked in browser JavaScript");
        assert.ok(!data.includes("Synthetic recipe for testing"));
      }
    }
  }
  scan(join(app, ".next/static"));
  for (let i = 0; i < installations.length; i++) {
    const item = installations[i],
      profile = profiles[i],
      other = profiles[1 - i];
    if (i === 0) await checkLayout(item, false);
    await checkHiddenStores(item, profile);
    if (i === 0) await checkLayout(item, true);
    if (i === 0)
      assert.equal(
        (await installations[1].get("/admin/catalog", installations[1].session)).status,
        404,
      );
    for (const [path, expected] of [
      ["/", "Updated " + profile.name],
      ["/menu", profile.product],
      ["/schedule", profile.market],
      ["/admin/overview", "Updated " + profile.name],
      ["/admin/recipes", profile.product],
      ["/admin/inventory", profile.ingredient],
      ["/admin/catalog", profile.product],
      ["/admin/costing", "Save ingredient price"],
      ["/admin/purchasing", "Purchasing"],
      ["/admin/production", "Production"],
    ]) {
      const response = await item.get(path, path.startsWith("/admin") ? item.session : "");
      const html = await response.text();
      assert.equal(response.status, 200, path);
      assert.ok(html.includes(expected), path + " missing " + expected);
      assert.equal(html.includes("Culina " + version), path.startsWith("/admin"), path);
      assert.ok(
        !html.includes(other.name) && !html.includes(other.product) && !html.includes(other.market),
        "Cross-installation content",
      );
      assert.match(response.headers.get("cache-control"), /no-store/);
      if (!path.startsWith("/admin")) {
        assert.ok(html.includes("--store-accent:" + profile.accent), path + " installation theme");
        assert.ok(!html.includes("--store-accent:" + other.accent));
        assert.ok(html.includes(path === "/" ? 'data-hero="classic"' : 'data-layout="grid"'));
      }
      if (!path.startsWith("/admin"))
        assert.ok(
          !html.includes("Synthetic recipe for testing"),
          "Private recipe leaked in public projection",
        );
    }
    assert.equal((await item.get("/admin/overview", installations[1 - i].session)).status, 404);
    assert.equal((await item.get("/admin/recipes/photo?id=sample-recipe")).status, 404);
    assert.equal((await item.get("/admin/not-a-module", item.session)).status, 404);
    assert.equal(
      (
        await fetch(item.env.APP_ORIGIN + "/auth/logout", {
          method: "POST",
          headers: { origin: "https://other.invalid", cookie: item.session },
          redirect: "manual",
        })
      ).status,
      403,
    );
    const op = new Client({ connectionString: item.opConnection });
    await op.connect();
    try {
      const history = await op.query(
        "SELECT revision,event,actor,snapshot->>'name' AS name FROM culina_config.configuration_audit ORDER BY revision",
      );
      assert.deepEqual(history.rows, [
        { revision: 1, event: "import", actor: item.operator, name: profile.name },
        { revision: 2, event: "edit", actor: profile.owner, name: "Updated " + profile.name },
        { revision: 3, event: "edit", actor: profile.owner, name: "Updated " + profile.name },
      ]);
      console.log(
        "Hidden dependencies, isolated reactivation and all three audit revisions verified.",
      );
      const postOwner = await checkOwners(item, installations[1 - i], profile, op);
      if (i === 0) await checkOnboarding(item, installations[1]);
      const image = Buffer.from([255, 216, 255, i, 255, 217]);
      await op.query("UPDATE recipe_cards SET photo=$1 WHERE id='sample-recipe'", [image]);
      const photo = "/admin/recipes/photo?id=sample-recipe";
      async function readPhoto(session, status, query = "") {
        const response = await item.get(photo + query, session);
        assert.equal(response.status, status);
        assert.match(response.headers.get("cache-control"), /private, no-store/);
        assert.equal(response.headers.get("x-content-type-options"), "nosniff");
        assert.deepEqual(
          Buffer.from(await response.arrayBuffer()),
          status === 200 ? image : Buffer.alloc(0),
        );
      }
      await readPhoto(item.session, 200, "&v=1");
      await readPhoto(installations[1 - i].session, 404);
      await readPhoto(item.session, 404, "&id=sample-recipe");
      await readPhoto(item.session, 404, "&role=owner");
      assert.equal((await item.get("/admin/recipes?installation=B", item.session)).status, 404);
      for (const [role, visible] of [
        ["manager", ["overview", "inventory", "purchasing", "recipes"]],
        ["employee", ["overview", "recipes"]],
      ]) {
        await op.query("UPDATE manager_accounts SET role=$1 WHERE github_id=$2", [
          role,
          profile.owner,
        ]);
        assert.equal((await item.get("/admin/settings", item.session)).status, 404);
        assert.equal(
          (await item.get("/admin/settings/themes?preview=cafe", item.session)).status,
          404,
        );
        assert.equal(
          (await item.get("/admin/settings/website?preview=1", item.session)).status,
          404,
        );
        assert.equal(
          (await item.get("/admin/settings/pages?preview=schedule", item.session)).status,
          404,
        );
        assert.equal((await postOwner(new URLSearchParams())).status, 403);
        await checkSetupDenied(item, item.session);
        for (const module of [
          "overview",
          "inventory",
          "purchasing",
          "recipes",
          "catalog",
          "costing",
          "production",
        ]) {
          const page = await item.get("/admin/" + module, item.session);
          assert.equal(page.status, visible.includes(module) ? 200 : 404, role + " " + module);
          const html = await page.text();
          assert.ok(!html.includes("Synthetic recipe for testing"));
          assert.ok(!html.includes('href="/admin/settings"'));
          if (module === "overview")
            for (const link of [
              "overview",
              "inventory",
              "purchasing",
              "recipes",
              "catalog",
              "costing",
              "production",
            ])
              assert.equal(
                html.includes('href="/admin/' + link + '"'),
                visible.includes(link),
                role + " " + link,
              );
        }
        await readPhoto(item.session, 200);
      }
      await op.query("UPDATE manager_accounts SET active=false WHERE github_id=$1", [
        profile.owner,
      ]);
      assert.equal((await item.get("/admin/overview", item.session)).status, 404);
      await readPhoto(item.session, 404);
      await checkSetupDenied(item, item.session);
      assert.equal((await item.get("/admin/settings", item.second)).status, 404);
      assert.equal((await item.get("/admin/settings/website?preview=1", item.second)).status, 404);
      assert.equal(
        (await item.get("/admin", item.session)).headers.get("location"),
        "/admin/sign-in",
      );
    } finally {
      await op.end();
    }
    const logout = await fetch(item.env.APP_ORIGIN + "/auth/logout", {
      method: "POST",
      headers: { origin: item.env.APP_ORIGIN, cookie: item.session },
      redirect: "manual",
    });
    assert.equal(logout.status, 303);
    assert.match(logout.headers.getSetCookie().join(";"), /Max-Age=0/i);
    const drift = new Client({ connectionString: item.opConnection });
    await drift.connect();
    try {
      await drift.query("GRANT UPDATE(role) ON manager_accounts TO " + item.runtime);
      assert.throws(
        () => run(["run", "db:upgrade"], item.env),
        "Unexpected core ACL must fail migration",
      );
    } finally {
      await drift.end();
    }
  }
  console.log(
    direct ? "Source platform" : "Packed standalone starter",
    "passed with two isolated PostgreSQL installations, public pages and synthetic OAuth.",
  );
} finally {
  for (const child of children) if (child.exitCode === null) child.kill();
  await Promise.all(
    children.map((child) =>
      child.exitCode === null ? new Promise((ok) => child.once("exit", ok)) : Promise.resolve(),
    ),
  );
  for (const { name, operator, runtime } of provisioned.reverse()) {
    await admin.query("DROP DATABASE IF EXISTS " + name + " WITH (FORCE)");
    await admin.query("DROP ROLE IF EXISTS " + runtime);
    await admin.query("DROP ROLE IF EXISTS " + operator);
  }
  await admin.end();
  if (directory) rmSync(directory, { recursive: true, force: true });
}
