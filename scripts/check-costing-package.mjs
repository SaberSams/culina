import { execFileSync } from "node:child_process";
import { mkdtempSync, symlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const temp = mkdtempSync(join(tmpdir(), "culina-costing-"));
const npm = (cwd, ...args) =>
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...args, "--offline", "--ignore-scripts"],
    { cwd, encoding: "utf8" },
  );
try {
  const [pkg, core] = JSON.parse(
    npm(
      process.cwd(),
      "pack",
      "--json",
      "--pack-destination",
      temp,
      "--workspace",
      "packages/costing",
      "--workspace",
      "packages/core",
    ),
  );
  assert.deepEqual(
    pkg.files.map((f) => f.path).sort(),
    [
      "LICENSE",
      "README.md",
      "dist/ratio.d.ts",
      "dist/ratio.js",
      "dist/planning.d.mts",
      "dist/planning.mjs",
      "dist/prices.d.mts",
      "dist/prices.mjs",
      "dist/production.d.mts",
      "dist/production.mjs",

      "dist/calculator.d.ts",
      "dist/calculator.js",
      "dist/index.d.ts",
      "dist/index.js",
      "package.json",
    ].sort(),
  );
  writeFileSync(join(temp, "package.json"), JSON.stringify({ private: true, type: "module" }));
  npm(
    temp,
    "install",
    "--no-audit",
    "--no-fund",
    "--legacy-peer-deps",
    "./" + pkg.filename,
    "./" + core.filename,
  );
  symlinkSync(
    join(process.cwd(), "node_modules/react"),
    join(temp, "node_modules/react"),
    "junction",
  );
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import {Calculator} from "@sabersams/culina-costing/calculator";import {margin} from "@sabersams/culina-costing";
import {createPlanner} from "@sabersams/culina-costing/planning";
if(!createPlanner||!Calculator||margin(200,2,1,300).profit!==200)throw Error("Invalid costing package");`,
    ],
    { cwd: temp },
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}
