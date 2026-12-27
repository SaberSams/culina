import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { test } from "node:test";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const lock = read("package-lock.json").packages;
const platform = read("starter/package.json");
const workspaces = readdirSync("packages").map((dir) => "packages/" + dir);

test("the platform resolves every Culina dependency from this checkout", () => {
  assert.equal(platform.private, true);
  assert.ok(lock[""].workspaces.includes("starter"));
  assert.deepEqual(lock.starter.dependencies, platform.dependencies);
  assert.equal(existsSync("starter/package-lock.json"), false);
  assert.equal(workspaces.length, 9);
  for (const dir of workspaces) {
    const { name, version } = read(dir + "/package.json");
    const path = "node_modules/" + name;
    assert.equal(platform.dependencies[name], version);
    assert.deepEqual(lock[path], { resolved: dir, link: true });
    assert.equal(realpathSync(path), realpathSync(dir));
    assert.equal(existsSync("starter/" + path), false);
    assert.deepEqual(
      Object.keys(lock).filter((key) => key.endsWith("/" + path)),
      [],
    );
  }
});

test("the root install is independent of private registries and exported archives", () => {
  for (const { resolved } of Object.values(lock)) {
    if (!resolved) continue;
    assert.doesNotMatch(resolved, /npm\.pkg\.github\.com|^file:|culina-packages\//);
  }
  const standalone = read("scripts/standalone/package-lock.json").packages[""];
  for (const dir of workspaces) {
    const { name, version } = read(dir + "/package.json");
    const file = name.slice(1).replace("/", "-") + "-" + version + ".tgz";
    assert.equal(standalone.dependencies[name], "file:culina-packages/" + file);
  }
});
