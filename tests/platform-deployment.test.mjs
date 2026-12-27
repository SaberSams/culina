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
