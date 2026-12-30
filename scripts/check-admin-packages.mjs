import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

const temp = mkdtempSync(join(tmpdir(), "culina-admin-"));
const names = ["auth", "admin", "ui"];
const npm = (args, cwd) =>
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...args, "--ignore-scripts", "--offline"],
    { cwd, encoding: "utf8" },
  );
try {
  const packed = JSON.parse(
    npm(
      [
        "pack",
        "--json",
        "--pack-destination",
        temp,
        ...names.flatMap((name) => ["--workspace", "packages/" + name]),
      ],
      process.cwd(),
    ),
  );
  assert.equal(packed.length, 3);
  for (const pkg of packed) {
    const files = ["LICENSE", "README.md", "dist/index.d.ts", "dist/index.js", "package.json"];
    if (pkg.name === "@sabersams/culina-admin")
      files.push(
        "dist/boundaries.d.mts",
        "dist/boundaries.mjs",
        "dist/registry.js",
        "dist/registry.d.ts",
      );
    if (pkg.name === "@sabersams/culina-ui") {
      files.push("dashboard.css", "recipes.css", "reader.css");
      for (const screen of [
        "adjustment-form",
        "barcode-catalog",
        "catalog",
        "controls",
        "count-client",
        "editor",
        "editor-focus",
        "forms",
        "inventory-client",
        "module-actions",
        "module-input",
        "module-views",
        "modules",
        "workflows",
        "lines",
        "order-form",
        "order-transitions",
        "picker",
        "production-types",
        "reader",
        "receive-form",
        "start-client",
        "supplier-client",
        "unit-options",
      ])
        files.push("dist/" + screen + ".js", "dist/" + screen + ".d.ts");
    }
    assert.deepEqual(pkg.files.map((f) => f.path).sort(), files.sort());
  }
  writeFileSync(join(temp, "package.json"), '{"private":true,"type":"module"}');
  // Supply the host React peer from this clean CI install without registry access.
  npm(
    [
      "install",
      "--no-audit",
      "--no-fund",
      "--legacy-peer-deps",
      ...packed.map((p) => "./" + p.filename),
    ],
    temp,
  );
  // Install the optional server composition peers from the same build.
  const peers = JSON.parse(
    npm(
      [
        "pack",
        "--json",
        "--pack-destination",
        temp,
        ...["core", "kitchen", "costing", "catalog"].flatMap((name) => [
          "--workspace",
          "packages/" + name,
        ]),
      ],
      process.cwd(),
    ),
  );
  npm(
    [
      "install",
      "--no-audit",
      "--no-fund",
      "--legacy-peer-deps",
      ...peers.map((p) => "./" + p.filename),
    ],
    temp,
  );
  for (const peer of ["react", "react-dom"])
    symlinkSync(resolve("node_modules", peer), join(temp, "node_modules", peer), "junction");
  for (const pkg of packed) {
    const manifest = JSON.parse(
      readFileSync(join(temp, "node_modules", pkg.name, "package.json"), "utf8"),
    );
    assert.equal(manifest.private, true);
    assert.equal(manifest.publishConfig.access, "restricted");
    assert.equal(manifest.publishConfig.registry, "https://npm.pkg.github.com");
  }
  // Compile against installed archives so workspace declarations cannot hide missing exports.
  const contract = "dashboard-contract.mts";
  writeFileSync(join(temp, contract), readFileSync(join("tests", "fixtures", contract)));
  execFileSync(
    process.execPath,
    [
      resolve("node_modules/typescript/bin/tsc"),
      "--noEmit",
      "--strict",
      "--module",
      "NodeNext",
      "--target",
      "ES2022",
      "--lib",
      "ES2022",
      contract,
    ],
    { cwd: temp, stdio: "inherit" },
  );
  const file = join(temp, "host.mjs");
  writeFileSync(
    file,
    names.map((name) => 'export * from "@sabersams/culina-' + name + '";').join("\n"),
  );
  const { Dashboard, configureAdmin, identity } = await import(pathToFileURL(file).href);
  assert.equal(identity("github", "1").provider, "github");
  const theme = configureAdmin({
    name: "Test",
    accent: "#880000",
    sidebar: "#003322",
    roles: ["owner"],
    features: [],
    navigation: [{ area: "overview", label: "Overview", href: "/admin" }],
  });
  const html = renderToStaticMarkup(
    createElement(Dashboard, {
      brand: theme.name,
      active: "/admin",
      links: theme.navigation("owner"),
      title: "Stock",
      subtitle: "Demo",
    }),
  );
  assert.match(html, /aria-current="page"/);
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
  import { renderModule, submitModule } from "@sabersams/culina-ui/modules";
  if(typeof renderModule!=="function" || typeof submitModule!=="function")throw Error("Missing dashboard exports");`,
    ],
    { cwd: temp },
  );
  // Resolve the public registry exactly as a browser consumer would, even with
  // unused exports retained. No auth, host, SQL or migration import is allowed.
  const registry = await build({
    absWorkingDir: temp,
    entryPoints: ["@sabersams/culina-admin/registry"],
    bundle: true,
    platform: "browser",
    format: "esm",
    treeShaking: false,
    write: false,
    metafile: true,
  });
  const inputs = Object.entries(registry.metafile.inputs);
  assert.equal(inputs.length, 1);
  assert.match(inputs[0][0].replaceAll("\\", "/"), /culina-admin\/dist\/registry\.js$/);
  assert.deepEqual(inputs[0][1].imports, []);
  assert.doesNotMatch(
    registry.outputFiles[0].text,
    /process\.env|DATABASE_URL|manager_accounts|schema_migrations|pg_advisory|CREATE TABLE|node:|require\(/,
  );

  // Inspect the client boundary inside the installed archive, including all bound controls.
  const uiDir = join(temp, "node_modules/@sabersams/culina-ui");
  const ui = JSON.parse(readFileSync(join(uiDir, "package.json"), "utf8"));
  const client = await build({
    entryPoints: [
      ...Object.entries(ui.exports)
        .filter(([key, value]) => key !== "./modules" && value.import)
        .map(([, value]) => join(uiDir, value.import)),
      join(temp, "node_modules/@sabersams/culina-costing/dist/calculator.js"),
    ],
    outdir: join(temp, "browser"),
    platform: "browser",
    bundle: true,
    write: false,
    metafile: true,
  });
  for (const file of client.outputFiles)
    assert.doesNotMatch(
      file.text,
      /manager_accounts|inventory_balances|DATABASE_URL|node:crypto|culina_schema_migrations/,
    );
  for (const path of Object.keys(client.metafile.inputs))
    assert.doesNotMatch(
      path,
      /culina-(?:db|admin)\/|\/(?:modules|module-actions|module-input|module-views|listings|prices|production)\.m?js$/,
    );
  console.log("Verified packed identity, policy, React shell and server/client boundaries.");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
