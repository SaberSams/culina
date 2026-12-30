import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { frameworkVersion, parseFrameworkVersion } from "../starter/lib/version.ts";

test("framework versions use a stable triple or a numbered development channel", () => {
  for (const version of ["0.0.0-dev.0", "1.3.8-preview.4", "1.0.0-rc.1", "12.3.0"])
    assert.equal(parseFrameworkVersion(version), version);
  for (const version of [
    null,
    100,
    "",
    "v1.0.0",
    "1.0",
    "01.0.0",
    "1.0.0-rc",
    "1.0.0-rc.01",
    "1.0.0-beta.1",
    "1.0.0\n",
    "0.0." + "8".repeat(70),
  ])
    assert.throws(() => parseFrameworkVersion(version), /Invalid Culina framework version/);
});

test("the operator reads the same version without repository metadata or secrets", () => {
  const args = ["--experimental-strip-types", "scripts/version.ts"];
  const output = execFileSync(process.execPath, args, {
    cwd: "starter",
    encoding: "utf8",
    env: { npm_package_version: "ignored", SESSION_KEY: "fixture-only" },
  });
  assert.equal(output.trim(), frameworkVersion);
});
