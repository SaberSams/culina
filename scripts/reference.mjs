import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { names, verifyRelease } from "./verify-release.mjs";
import { readFileSync } from "node:fs";

const dir = mkdtempSync(join(tmpdir(), "culina-reference-"));
const npm = (cwd, ...args) =>
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...args, "--offline", "--ignore-scripts"],
    { cwd, encoding: "utf8" },
  );
try {
  const flag = process.argv.indexOf("--release");
  const releaseDir = flag === -1 ? null : resolve(process.argv[flag + 1]);
  const release = releaseDir ? verifyRelease(releaseDir) : null;
  const dashboard = process.argv.includes("--dashboard");
  if (dashboard && release)
    throw Error("Use only the historical eight-package set for staged rehearsal.");
  const packageNames = dashboard ? [...names, "@sabersams/culina-dashboard"] : names;
  const archives = release
    ? release.packages
    : JSON.parse(
        npm(
          process.cwd(),
          "pack",
          "--json",
          "--pack-destination",
          dir,
          ...packageNames.flatMap((name) => ["--workspace", name]),
        ),
      );
  if (release)
    for (const p of archives) cpSync(join(releaseDir, p.filename), join(dir, p.filename));
  // Staged rehearsal remains limited to the current released package set.
  assert.deepEqual(archives.map((pkg) => pkg.name).sort(), [...packageNames].sort());
  writeFileSync(join(dir, "package.json"), '{"private":true,"type":"module"}');
  npm(
    dir,
    "install",
    "--no-audit",
    "--no-fund",
    "--legacy-peer-deps",
    ...archives.map((p) => "./" + p.filename),
  );
  if (release) {
    const lock = JSON.parse(readFileSync(join(dir, "package-lock.json"), "utf8"));
    for (const p of archives) {
      const installed = lock.packages["node_modules/" + p.name];
      assert.equal(installed.version, release.version);
      assert.equal(installed.integrity, p.integrity);
    }
  }
  for (const peer of ["react", "react-dom", "@electric-sql/pglite", "esbuild"]) {
    const target = join(dir, "node_modules", peer);
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(resolve("node_modules", peer), target, "junction");
  }
  cpSync("reference", join(dir, "reference"), { recursive: true });
  const { start } = await import(pathToFileURL(join(dir, "reference/server.mjs")).href);
  const options = dashboard
    ? await import(pathToFileURL(join(dir, "reference/dashboard.mjs")).href)
    : {};
  if (process.argv.includes("--check")) {
    if (release) {
      const { upgrade } = await import(pathToFileURL(join(dir, "reference/upgrade.mjs")).href);
      await upgrade(resolve("packages/db/sql"));
    }
    const { verify } = await import(pathToFileURL(join(dir, "reference/check.mjs")).href);
    for (const profile of dashboard ? ["truck", "bakery"] : ["bakery", "pantry"]) {
      const app = await start(profile, options);
      try {
        await verify(app, profile, { shell: dashboard });
      } finally {
        await app.close();
      }
    }
  } else {
    const profile =
      process.argv.slice(2).find((arg) => !arg.startsWith("--")) ??
      (dashboard ? "truck" : "bakery");
    const app = await start(profile, options);
    console.log("Disposable Culina dashboard at " + app.url + app.basePath + "/overview");
    try {
      await new Promise((resolve) => {
        process.once("SIGINT", resolve);
        process.once("SIGTERM", resolve);
      });
    } finally {
      await app.close();
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
