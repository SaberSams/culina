import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const temp = mkdtempSync(join(tmpdir(), "culina-catalog-"));
const npm = (cwd, ...args) =>
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...args, "--offline", "--ignore-scripts"],
    { cwd, encoding: "utf8" },
  );
try {
  const [pkg] = JSON.parse(
    npm(
      process.cwd(),
      "pack",
      "--json",
      "--pack-destination",
      temp,
      "--workspace",
      "packages/catalog",
    ),
  );
  assert.deepEqual(
    pkg.files.map((f) => f.path).sort(),
    [
      "LICENSE",
      "README.md",
      "dist/listings.d.mts",
      "dist/listings.mjs",

      "dist/index.d.ts",
      "dist/index.js",
      "package.json",
    ].sort(),
  );
  writeFileSync(join(temp, "package.json"), JSON.stringify({ private: true, type: "module" }));
  npm(temp, "install", "--legacy-peer-deps", "--no-audit", "--no-fund", "./" + pkg.filename);
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import {publish} from "@sabersams/culina-catalog";
if(publish([]).length) throw Error("Unexpected product");`,
    ],
    { cwd: temp },
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}
