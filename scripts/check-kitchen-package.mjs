import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { build } from "esbuild";

const temp = mkdtempSync(join(tmpdir(), "culina-kitchen-"));
const npm = (cwd, ...args) =>
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...args, "--offline", "--ignore-scripts"],
    { cwd, encoding: "utf8" },
  );
try {
  const packages = JSON.parse(
    npm(
      process.cwd(),
      "pack",
      "--json",
      "--pack-destination",
      temp,
      "--workspace",
      "packages/core",
      "--workspace",
      "packages/kitchen",
    ),
  );
  const kitchen = packages.find((p) => p.name === "@sabersams/culina-kitchen");
  for (const file of kitchen.files)
    assert.match(file.path, /^(LICENSE|README\.md|package\.json|dist\/[a-z-]+\.(m?js|d\.m?ts))$/);
  writeFileSync(join(temp, "package.json"), JSON.stringify({ private: true, type: "module" }));
  npm(temp, "install", "--no-audit", "--no-fund", ...packages.map((p) => "./" + p.filename));
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import {createKitchen} from "@sabersams/culina-kitchen";
const app=createKitchen({locationId:"bakery",categories:["cookies"],db:{}});
if(typeof app.receiveOrder!=="function" || typeof app.saveCard!=="function") throw Error("Missing workflows");`,
    ],
    { cwd: temp },
  );
  const output = await build({
    stdin: {
      resolveDir: temp,
      contents: ["cards", "recipe-scale", "scan-queue"]
        .map((n) => 'export * from "@sabersams/culina-kitchen/' + n + '";')
        .join("\n"),
    },
    platform: "browser",
    bundle: true,
    write: false,
    metafile: true,
  });
  assert.doesNotMatch(
    output.outputFiles[0].text,
    /manager_accounts|inventory_balances|DATABASE_URL|node:crypto/,
  );
  console.log(
    "Kitchen archive installed offline and browser helpers bundled without server modules.",
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}
