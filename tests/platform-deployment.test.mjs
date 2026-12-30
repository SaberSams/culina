import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

const read = (file) => JSON.parse(readFileSync(file, "utf8"));

test("Vercel builds the persistent app from the root and keeps exports independent", () => {
  const direct = read("starter/vercel.json");
  const exported = read("scripts/standalone/vercel.json");
  assert.equal(direct.framework, "nextjs");
  assert.equal(direct.ignoreCommand, exported.ignoreCommand);
  assert.equal(read("apps/demo/vercel.json").ignoreCommand, undefined);
  assert.equal(direct.installCommand, "cd .. && " + exported.installCommand);
  assert.equal(
    direct.buildCommand,
    "node --experimental-strip-types scripts/vercel-build.ts && cd .. && npm run platform:build",
  );
  const { scripts } = read("package.json");
  assert.equal(scripts["platform:build"], "npm run build && npm --prefix starter run build");
  assert.equal(scripts["platform:start"], "npm --prefix starter run start");
  assert.match(read("starter/package.json").scripts.start, /^npm run check:startup && /);
});

test(
  "Vercel skips persistent Git previews before installation and keeps Production validation",
  {
    skip: process.platform === "win32" && "Vercel runs the ignore command in a POSIX shell",
  },
  () => {
    const { ignoreCommand } = read("starter/vercel.json");
    const deployment = { VERCEL: "1", VERCEL_PROJECT_PRODUCTION_URL: "shop.example" };
    for (const [metadata, ignored, accepted] of [
      [{ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "main" }, true, false],
      [{ VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "dev" }, false, true],
      [{ VERCEL_ENV: "production", VERCEL_TARGET_ENV: "staging" }, false, false],
      [{}, false, false],
    ]) {
      const env = { ...deployment, ...metadata };
      // Vercel cancels on zero and continues on one. A forced build still runs preflight.
      const decision = spawnSync("sh", ["-c", ignoreCommand], { env, encoding: "utf8" });
      assert.ifError(decision.error);
      assert.equal(decision.status, ignored ? 0 : 1, decision.stderr);
      const build = spawnSync(
        process.execPath,
        ["--experimental-strip-types", "starter/scripts/vercel-build.ts"],
        { env, encoding: "utf8" },
      );
      assert.ifError(build.error);
      assert.equal(build.status, accepted ? 0 : 1, build.stderr);
      if (ignored) assert.match(build.stderr, /apps\/demo/);
    }
  },
);

test("the platform traces workspaces and rejects operator settings before Next starts", () => {
  function load(env) {
    const script =
      'import config from "./next.config.mjs"; console.log(config.outputFileTracingRoot)';
    return spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: "starter",
      encoding: "utf8",
      env,
    });
  }
  const config = load({});
  assert.equal(config.status, 0, config.stderr);
  assert.equal(resolve(config.stdout.trim()), process.cwd());
  for (const key of ["MIGRATION_DATABASE_URL", "OWNER_GITHUB_ID", "ALLOW_SYNTHETIC_SEED"]) {
    const result = load({ [key]: "operator-fixture" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Remove operator credentials/);
    assert.doesNotMatch(result.stderr, /operator-fixture/);
  }
});
