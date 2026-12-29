import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { PGlite } from "@electric-sql/pglite";
const cwd = mkdtempSync(join(tmpdir(), "culina-db-"));
const npm = (args, dir = cwd) =>
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...args, "--offline", "--ignore-scripts"],
    { cwd: dir, encoding: "utf8" },
  );
const db = new PGlite();
try {
  const [pack] = JSON.parse(
    npm(
      ["pack", "--workspace", "@sabersams/culina-db", "--json", "--pack-destination", cwd],
      process.cwd(),
    ),
  );
  assert.deepEqual(pack.files.map((f) => f.path).sort(), [
    "LICENSE",
    "README.md",
    "dist/history.generated.d.ts",
    "dist/history.generated.js",
    "dist/index.d.ts",
    "dist/index.js",
    "dist/installation.d.ts",
    "dist/installation.js",
    "dist/migrations.d.ts",
    "dist/migrations.js",
    "dist/module-plan.d.ts",
    "dist/module-plan.js",
    "dist/sql.generated.d.ts",
    "dist/sql.generated.js",
    "package.json",
  ]);
  writeFileSync(join(cwd, "package.json"), '{"private":true,"type":"module"}');
  npm(["install", "--no-audit", "--no-fund", "./" + pack.filename]);
  const probe = join(cwd, "probe.mjs");
  writeFileSync(probe, 'export * from "@sabersams/culina-db";');
  // Bundle the installed server entry without tree shaking to catch even unused imports.
  const bundle = join(cwd, "server.mjs");
  const result = await build({
    entryPoints: [probe],
    outfile: bundle,
    bundle: true,
    platform: "node",
    format: "esm",
    treeShaking: false,
    metafile: true,
  });
  assert.deepEqual(
    Object.keys(result.metafile.inputs)
      .filter((path) => path.includes("culina-db/dist/"))
      .map((path) => path.split("/").pop()),
    ["index.js"],
  );
  assert.doesNotMatch(
    readFileSync(bundle, "utf8"),
    /node:fs|readFileSync|culina_schema_migrations|pg_advisory_xact_lock/,
  );
  const runtime = await import(pathToFileURL(bundle).href);
  assert.deepEqual(Object.keys(runtime), ["dedicatedClient", "inventoryAt", "withDatabase"]);
  const { inventoryAt } = runtime;
  const operator = join(cwd, "operator.mjs");
  writeFileSync(operator, 'export * from "@sabersams/culina-db/migrations";');
  const { initialize, provision, initializeModules, migrateApplication } = await import(
    pathToFileURL(operator).href
  );
  assert.equal(await initialize(db), "installed");
  const source = (file) =>
    readFileSync(new URL("../packages/db/sql/" + file + ".sql", import.meta.url), "utf8").replace(
      /\r\n/g,
      "\n",
    );
  const expected = createHash("sha256")
    .update(source("baseline") + "\0" + source("001"))
    .digest("hex");
  assert.equal(
    (await db.query("SELECT checksum FROM culina_schema_migrations WHERE version='001'")).rows[0]
      .checksum,
    expected,
  );
  assert.equal(await initialize(db), "unchanged");
  assert.deepEqual(await inventoryAt(db, "prep"), []);
  assert.deepEqual(
    await migrateApplication(db, {
      schema: "example",
      lockKey: [124, 2],
      sources: [{ name: "001_install.sql", sql: "CREATE TABLE example.data(id int)" }],
    }),
    ["001_install.sql"],
  );
  const startup = join(cwd, "startup.mjs");
  writeFileSync(startup, 'export * from "@sabersams/culina-db/installation";');
  const check = await build({
    entryPoints: [startup],
    platform: "node",
    bundle: true,
    format: "esm",
    treeShaking: false,
    write: false,
  });
  assert.doesNotMatch(
    check.outputFiles[0].text,
    /CREATE TABLE|CREATE SCHEMA|pg_advisory_xact_lock|node:crypto/,
  );
  const { checkInstallation, InstallationError } = await import(pathToFileURL(startup).href);
  const config = { schema: "operations", locationId: "prep", modules: ["overview", "production"] };
  await assert.rejects(
    provision(db, {
      ownerGithubId: "42",
      locationName: "Prep",
      locationId: "prep",
      deferOwner: "yes",
    }),
    /Invalid bootstrap settings/,
  );
  await provision(db, { ownerGithubId: "42", locationName: "Prep", locationId: "prep" });
  await initializeModules(db, config);
  await checkInstallation(db, config);
  await assert.rejects(
    checkInstallation(db, { ...config, locationId: "other" }),
    (error) => error instanceof InstallationError && error.state === "drifted",
  );
  console.log(pack.id, "passed isolated offline install and schema setup");
} finally {
  await db.close();
  rmSync(cwd, { recursive: true, force: true });
}
