import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import assert from "node:assert/strict";
import { channel } from "./release-policy.mjs";

export const names = ["core", "auth", "admin", "db", "catalog", "kitchen", "costing", "ui"].map(
  (name) => "@sabersams/culina-" + name,
);

export function verifyRelease(dir) {
  const release = JSON.parse(readFileSync(join(dir, "release.json"), "utf8"));
  const tag = channel(release.version);
  assert.deepEqual(release.packages.map((p) => p.name).sort(), [...names].sort());
  for (const { name, filename, integrity } of release.packages) {
    assert.equal(filename, name.slice(1).replace("/", "-") + "-" + release.version + ".tgz");
    const archive = join(dir, filename);
    const digest = "sha512-" + createHash("sha512").update(readFileSync(archive)).digest("base64");
    assert.equal(digest, integrity, filename + " integrity");
    const manifest = JSON.parse(
      execFileSync("tar", ["-xOf", archive, "package/package.json"], { encoding: "utf8" }),
    );
    assert.equal(manifest.name, name);
    assert.equal(manifest.version, release.version);
    assert.equal(manifest.private, undefined);
    assert.equal(manifest.scripts, undefined);
    assert.deepEqual(manifest.publishConfig, {
      registry: "https://npm.pkg.github.com",
      access: "restricted",
      tag,
    });
    for (const [peer, version] of Object.entries(manifest.peerDependencies ?? {})) {
      if (peer.startsWith("@sabersams/")) {
        assert.ok(names.includes(peer));
        assert.equal(version, release.version);
      }
    }
  }
  return release;
}
