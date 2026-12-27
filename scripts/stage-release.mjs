import { channel } from "./release-policy.mjs";
import { names, verifyRelease } from "./verify-release.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const version = process.argv[2];
const tag = channel(version);
const out = resolve(process.argv[3]);
mkdirSync(out, { recursive: true });
assert.equal(readdirSync(out).length, 0, "Use an empty output directory");
const registry = "https://npm.pkg.github.com";
const packages = [];
function pack(cwd) {
  const [p] = JSON.parse(
    execFileSync(
      "npm",
      ["pack", "--json", "--ignore-scripts", "--workspaces=false", "--pack-destination", out],
      { cwd, encoding: "utf8" },
    ),
  );
  return p;
}
for (const name of names) {
  const dir = "packages/" + name.slice("@sabersams/culina-".length);
  const temp = mkdtempSync(join(tmpdir(), "culina-"));
  try {
    const source = pack(dir);
    assert.equal(source.name, name);
    const archive = join(out, source.filename);
    execFileSync("tar", ["-xzf", archive, "-C", temp, "--strip-components=1"]);
    rmSync(archive);
    const path = join(temp, "package.json");
    const m = JSON.parse(readFileSync(path, "utf8"));
    assert.equal(m.private, true);
    assert.equal(m.license, "Apache-2.0");
    assert.equal(readFileSync(join(temp, "LICENSE"), "utf8"), readFileSync("LICENSE", "utf8"));
    assert.equal(m.version, "0.1.0-rc.1");
    assert.equal(m.repository.url, "git+https://github.com/SaberSams/culina.git");
    assert.equal(m.publishConfig.registry, registry);
    assert.equal(m.publishConfig.access, "restricted");
    for (const file of source.files)
      assert.match(
        file.path,
        /^(LICENSE|README\.md|package\.json|(?:dashboard|reader|recipes)\.css|(?:sql|dist)\/.+)$/,
      );
    assert.ok(source.files.some((f) => f.path.startsWith("dist/")));
    for (const key of Object.keys(m.peerDependencies ?? {})) {
      if (!key.startsWith("@sabersams/")) continue;
      assert.ok(names.includes(key));
      assert.equal(m.peerDependencies[key], m.version);
      m.peerDependencies[key] = version;
    }
    delete m.private;
    delete m.scripts;
    m.publishConfig.tag = tag;
    m.version = version;
    writeFileSync(path, JSON.stringify(m, null, 2) + "\n");
    const { filename, integrity, files } = pack(temp);
    assert.deepEqual(files.map((f) => f.path).sort(), source.files.map((f) => f.path).sort());
    packages.push({ name, filename, integrity });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
writeFileSync(join(out, "release.json"), JSON.stringify({ version, packages }, null, 2) + "\n");
verifyRelease(out);
console.log("Verified all eight staged manifests and archive integrities for " + version);
