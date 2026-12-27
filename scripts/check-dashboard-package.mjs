import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { names } from "./verify-release.mjs";
import { checkNextHost } from "./check-next-host.mjs";
import { verifyShellBrowser } from "./check-dashboard-browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "culina-dashboard-"));
const dashboard = "@sabersams/culina-dashboard";
const all = [...names, dashboard];
const npm = (cwd, ...args) =>
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...args, "--offline", "--ignore-scripts"],
    { cwd, encoding: "utf8" },
  );
try {
  const archives = JSON.parse(
    npm(
      process.cwd(),
      "pack",
      "--json",
      "--pack-destination",
      dir,
      ...all.flatMap((name) => ["--workspace", name]),
    ),
  );
  assert.deepEqual(archives.map((p) => p.name).sort(), [...all].sort());
  const packed = archives.find((p) => p.name === dashboard);
  assert.deepEqual(packed.files.map((f) => f.path).sort(), [
    "LICENSE",
    "README.md",
    "dist/configuration.d.ts",
    "dist/configuration.js",
    "dist/index.d.ts",
    "dist/index.js",
    "dist/next-host.d.ts",
    "dist/next-host.js",
    "dist/pages.d.ts",
    "dist/pages.js",
    "dist/server.d.ts",
    "dist/server.js",
    "dist/shell.d.ts",
    "dist/shell.js",
    "package.json",
    "shell.css",
  ]);
  writeFileSync(join(dir, "package.json"), '{"private":true,"type":"module"}');
  npm(
    dir,
    "install",
    "--no-audit",
    "--no-fund",
    "--legacy-peer-deps",
    ...archives.map((p) => "./" + p.filename),
  );
  const license = readFileSync("LICENSE", "utf8");
  for (const name of all) {
    const installed = join(dir, "node_modules", name);
    const pkg = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
    assert.equal(pkg.license, "Apache-2.0", name);
    assert.equal(readFileSync(join(installed, "LICENSE"), "utf8"), license, name);
  }
  for (const peer of ["react", "react-dom", "@types", "@electric-sql/pglite", "esbuild"]) {
    const target = join(dir, "node_modules", peer);
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(resolve("node_modules", peer), target, "junction");
  }

  const manifest = JSON.parse(
    readFileSync(join(dir, "node_modules", dashboard, "package.json"), "utf8"),
  );
  assert.equal(manifest.private, true);
  assert.equal(manifest.exports["./server"].browser, null);
  assert.equal(manifest.exports["./shell.css"], "./shell.css");
  assert.deepEqual(manifest.sideEffects, ["*.css"]);
  for (const [name, version] of Object.entries(manifest.peerDependencies)) {
    if (name.startsWith("@sabersams/")) {
      assert.ok(names.includes(name));
      assert.equal(version, manifest.version);
    }
  }
  const fixture = "dashboard-package-contract.mts";
  cpSync(join("tests", "fixtures", fixture), join(dir, fixture));
  execFileSync(
    process.execPath,
    [
      resolve("node_modules/typescript/bin/tsc"),
      "--noEmit",
      "--strict",
      "--exactOptionalPropertyTypes",
      "--noUncheckedIndexedAccess",
      "--module",
      "NodeNext",
      "--target",
      "ES2022",
      "--lib",
      "ES2022,DOM",
      fixture,
    ],
    { cwd: dir, stdio: "inherit" },
  );

  const suites = [
    "dashboard-package.test.mjs",
    "dashboard-shell.test.mjs",
    "dashboard-configuration.test.mjs",
    "dashboard-next-host.test.mjs",
  ];
  for (const test of suites) cpSync(join("tests", test), join(dir, test));
  cpSync(
    join("tests", "fixtures", "dashboard-shell.mjs"),
    join(dir, "fixtures", "dashboard-shell.mjs"),
  );
  execFileSync(process.execPath, ["--test", ...suites], { cwd: dir, stdio: "inherit" });

  await checkNextHost(dir);

  const bundle = (entry) =>
    build({
      stdin: { contents: entry, resolveDir: dir },
      platform: "browser",
      bundle: true,
      write: false,
      outdir: join(dir, "browser"),
      metafile: true,
      logLevel: "silent",
    });
  const client = await bundle(
    'import "@sabersams/culina-ui/dashboard.css"; import "@sabersams/culina-dashboard/shell.css"; export { Dashboard, AdminTheme, Metrics, DashboardState, DashboardShell, DashboardPageState, DashboardPanel, DashboardOverview } from "@sabersams/culina-dashboard";',
  );
  assert.ok(
    client.outputFiles.some(
      (file) => file.path.endsWith(".css") && file.text.includes(".culina-shell-module-grid"),
    ),
  );
  for (const path of Object.keys(client.metafile.inputs))
    assert.doesNotMatch(
      path,
      /culina-(?:db|auth|admin|kitchen|catalog|costing)\/|\/(?:server|modules|module-actions)\.m?js$/,
    );
  for (const file of client.outputFiles)
    assert.doesNotMatch(
      file.text,
      /manager_accounts|DATABASE_URL|node:crypto|culina_schema_migrations/,
    );
  await assert.rejects(
    () =>
      bundle(
        'export { renderModule, configureBusinessDashboard, createNextDashboardHost } from "@sabersams/culina-dashboard/server";',
      ),
    /Could not resolve/,
  );
  const { startShellFixture } = await import(
    pathToFileURL(join(dir, "fixtures", "dashboard-shell.mjs")).href
  );
  const app = await startShellFixture();
  try {
    for (const path of app.paths) {
      const response = await fetch(app.url + "/" + path);
      assert.equal(response.status, 200, path);
      const page = await response.text();
      assert.match(page, /class="culina-shell"/);
      assert.equal(page.split("</nav>")[0].match(/aria-current="page"/g)?.length, 1);
      assert.doesNotMatch(page, /Synthetic private error/);
    }
    for (const path of ["juniper/inventory", "juniper/catalog", "fern/unknown"])
      assert.equal((await fetch(app.url + "/" + path)).status, 404, path);
    if (process.env.CULINA_CHROME) await verifyShellBrowser(app.url, app.paths);
    else console.log("Packed shell Chromium checks skipped (set CULINA_CHROME).");
  } finally {
    await app.close();
  }
  // The same disposable reference host executes packed dashboard workflows.
  // No workspace resolution, live database or production authentication.
  cpSync("reference", join(dir, "reference"), { recursive: true });
  const { start } = await import(pathToFileURL(join(dir, "reference/server.mjs")).href);
  // The development-only synthetic identity must never run in production.
  for (const env of [{ NODE_ENV: "production" }, { VERCEL_ENV: "preview" }]) {
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'import assert from "node:assert/strict"; import { start } from "./reference/server.mjs"; await assert.rejects(start("truck"), /local development only/);',
      ],
      { cwd: dir, env: { ...process.env, ...env }, stdio: "inherit" },
    );
  }
  const { verify } = await import(pathToFileURL(join(dir, "reference/check.mjs")).href);
  const options = await import(pathToFileURL(join(dir, "reference/dashboard.mjs")).href);
  for (const profile of ["truck", "bakery"]) {
    const reference = await start(profile, options);
    try {
      await verify(reference, profile, { shell: true });
    } finally {
      await reference.close();
    }
  }
  console.log(
    "Verified private dashboard: packed declarations, scoped shell/pages, HTTP states, client styles and server boundary.",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
