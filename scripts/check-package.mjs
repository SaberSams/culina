import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const cwd = mkdtempSync(join(tmpdir(), "culina-consumer-"));
const run = (args, dir = cwd) =>
  execFileSync(process.execPath, args, {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
const npm = (...args) => [process.env.npm_execpath, ...args];
const entry = "@sabersams/culina-core/units";
try {
  const [pack] = JSON.parse(
    run(
      npm(
        "pack",
        "--workspace",
        "@sabersams/culina-core",
        "--json",
        "--ignore-scripts",
        "--offline",
        "--pack-destination",
        cwd,
      ),
      process.cwd(),
    ),
  );
  const allowed = ["LICENSE", "README.md", "dist/units.d.ts", "dist/units.js", "package.json"];
  assert.deepEqual(pack.files.map((f) => f.path).sort(), allowed);
  assert.equal(pack.name, "@sabersams/culina-core");
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ private: true, type: "module" }));
  run(
    npm(
      "install",
      "--offline",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "./" + pack.filename,
    ),
  );
  const installed = join(cwd, "node_modules", pack.name);
  assert.equal(realpathSync(installed), join(realpathSync(cwd), "node_modules", pack.name));
  const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
  assert.equal(manifest.private, true);
  assert.deepEqual(manifest.publishConfig, {
    registry: "https://npm.pkg.github.com",
    access: "restricted",
    tag: "rc",
  });
  assert.deepEqual(Object.keys(manifest.exports), ["./units"]);
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
  const fixture = `
import { canonicalUnit, assertCompatible, toBaseQuantity, formatQuantity } from "${entry}";
// Three 24-cookie batches need 900 g. Compare in exact 1/100000 g increments.
const bag = toBaseQuantity("5","lb");
const used = 300 * (72 / 24);
if (bag !== "2267.96185" || used !== 900 ||
 BigInt(bag.replace(".",""))-BigInt(used)*100000n !== 136796185n ||
 formatQuantity(bag,"lb") !== "5") throw new Error("Bakery inventory mismatch");
let rejected = false;
try { assertCompatible("cup","g","g"); } catch { rejected=true; }
if(!rejected) throw new Error("Volume must not be treated as mass");
if(canonicalUnit("mass")!=="g"||canonicalUnit("volume")!=="L"||canonicalUnit("count")!=="each"){
 throw new Error("Packed consumer returned the wrong base units");
}
`;
  writeFileSync(join(cwd, "consumer.mjs"), fixture);
  run(["consumer.mjs"]);
  writeFileSync(
    join(cwd, "consumer.ts"),
    fixture +
      `
import type { Dimension, CanonicalUnit } from "${entry}";
const dimension: Dimension = "mass";
const grams: "g" = canonicalUnit(dimension);
const unit: CanonicalUnit = grams;
// @ts-expect-error A length is not an inventory dimension.
canonicalUnit("length");
`,
  );
  run([
    require.resolve("typescript/bin/tsc"),
    "--module",
    "NodeNext",
    "--target",
    "ES2022",
    "--strict",
    "--noEmit",
    "--pretty",
    "false",
    "consumer.ts",
  ]);
  const result = await build({
    absWorkingDir: cwd,
    entryPoints: ["consumer.mjs"],
    platform: "browser",
    format: "esm",
    bundle: true,
    metafile: true,
    outfile: "browser.mjs",
  });
  assert.deepEqual(Object.keys(result.metafile.inputs).sort(), [
    "consumer.mjs",
    "node_modules/" + pack.name + "/dist/units.js",
  ]);
  run(["browser.mjs"]);
  console.log(
    pack.id,
    "passed file allowlist, offline install, Node ESM, strict declarations and browser bundle checks.",
  );
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
