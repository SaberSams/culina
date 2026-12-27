import { channel } from "./release-policy.mjs";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";

// Run from a consumer checkout with an independently reviewed CI release manifest.
const file = resolve(process.argv[2]);
const { version, packages } = JSON.parse(readFileSync(file, "utf8"));
const local = process.argv[3] === "--local";
channel(version);
const original = readFileSync("package.json");
const lock = readFileSync("package-lock.json");
const app = JSON.parse(original);
const scope = "@sabersams/culina-";
const names = Object.keys(app.dependencies).filter((n) => n.startsWith(scope));
assert.equal(names.length, 8);
assert.deepEqual(packages.map((p) => p.name).sort(), names.sort());
for (const { name, filename } of packages) {
  assert.equal(filename, name.slice(1).replace("/", "-") + "-" + version + ".tgz");
  app.dependencies[name] = local ? "file:" + resolve(dirname(file), filename) : version;
}
try {
  writeFileSync("package.json", JSON.stringify(app, null, 2) + "\n");
  execFileSync(
    "npm",
    ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"],
    { stdio: "inherit" },
  );
  const pinned = JSON.parse(readFileSync("package-lock.json")).packages;
  for (const { name, integrity } of packages) {
    const item = pinned["node_modules/" + name];
    assert.equal(item.version, version);
    assert.match(integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
    assert.equal(item.integrity, integrity);
    if (!local) assert.equal(new URL(item.resolved).origin, "https://npm.pkg.github.com");
  }
} catch (error) {
  writeFileSync("package.json", original);
  writeFileSync("package-lock.json", lock);
  throw error;
}
