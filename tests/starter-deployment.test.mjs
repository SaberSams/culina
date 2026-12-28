import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const production = {
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_PROJECT_PRODUCTION_URL: "shop.example",
  VERCEL_URL: "untrusted-alias.example",
};
const secrets = {
  GITHUB_CLIENT_ID: "fixture",
  GITHUB_CLIENT_SECRET: randomBytes(16).toString("hex"),
  SESSION_KEY: randomBytes(32).toString("hex"),
  DATABASE_URL: "postgresql://runtime:fixture@localhost/shop",
};

// Isolate each deployment from the caller's environment, including local operator credentials.
function run(env, args, ok) {
  const result = spawnSync(process.execPath, ["--experimental-strip-types", ...args], {
    env,
    encoding: "utf8",
  });
  assert.ifError(result.error);
  assert.equal(result.status, ok ? 0 : 1, result.stderr);
  for (const secret of [secrets.GITHUB_CLIENT_SECRET, secrets.SESSION_KEY, secrets.DATABASE_URL])
    assert.ok(!(result.stdout + result.stderr).includes(secret));
  return result.stdout.trim();
}

function config(env, expression, ok = true) {
  return run(
    { ...secrets, ...env },
    [
      "--input-type=module",
      "-e",
      `import { authConfig, databaseUrl } from "./starter/lib/config.ts"; console.log(${expression})`,
    ],
    ok,
  );
}

test("standalone build validates production metadata without secrets or a database", () => {
  const build = ["starter/scripts/vercel-build.ts"];
  run(production, build, true);
  run({}, build, false);
  run({ ...production, VERCEL_ENV: "preview" }, build, false);
  run({ ...production, VERCEL_PROJECT_PRODUCTION_URL: "" }, build, false);
  run({ ...production, CULINA_DEV_ACCENT: "#123456" }, build, false);
  run({ ...production, BUSINESS_TIME_ZONE: "+02:00" }, build, false);
  run({ ...production, BUSINESS_CURRENCY: "EUR" }, build, false);
});

test("production preflight runs before the shared workspaces are compiled", () => {
  const root = mkdtempSync(join(tmpdir(), "culina-preflight-"));
  try {
    for (const path of ["lib", "scripts", "package.json"])
      cpSync(join("starter", path), join(root, path), { recursive: true });
    run(production, [join(root, "scripts", "vercel-build.ts")], true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("OAuth uses the production domain or a trusted override, never a deployment alias", () => {
  const callback = "authConfig().callback";
  assert.equal(config(production, callback), "https://shop.example/auth/callback");
  assert.equal(
    config({ ...production, APP_ORIGIN: "https://custom.example" }, callback),
    "https://custom.example/auth/callback",
  );
  assert.equal(
    config({ APP_ORIGIN: "http://localhost:3000" }, callback),
    "http://localhost:3000/auth/callback",
  );
  for (const domain of ["shop.example/path", "user@shop.example", "shop.example?alias", ""])
    config({ ...production, VERCEL_PROJECT_PRODUCTION_URL: domain }, callback, false);
  config({ ...production, APP_ORIGIN: "http://localhost:3000" }, callback, false);
});

test("previews, incomplete metadata and operator settings block auth and storage", () => {
  for (const overrides of [
    { VERCEL_ENV: "preview" },
    { VERCEL_ENV: "" },
    { VERCEL_TARGET_ENV: "staging" },
    { VERCEL: "" },
    { MIGRATION_DATABASE_URL: secrets.DATABASE_URL },
    { OWNER_GITHUB_ID: "123" },
    { ALLOW_SYNTHETIC_SEED: "yes" },
  ]) {
    const env = { ...production, APP_ORIGIN: "https://shop.example", ...overrides };
    config(env, "authConfig().callback", false);
    config(env, 'Boolean(databaseUrl("DATABASE_URL"))', false);
  }
  assert.equal(config(production, 'Boolean(databaseUrl("DATABASE_URL"))'), "true");
});
