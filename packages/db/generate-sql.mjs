import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const files = {
  baseline: "baseline",
  migration: "001",
  quantityMigration: "002",
  countMigration: "003",
  catalog: "catalog-001",
  costing: "costing-001",
  production: "production-001",
  structure: "structure",
};
const sources = {};
const lines = ["// Generated from packages/db/sql by generate-sql.mjs. Do not edit."];
for (const [name, file] of Object.entries(files)) {
  // Keep the original checksum input, including trailing whitespace.
  const sql = readFileSync(new URL(`./sql/${file}.sql`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );
  sources[name] = sql;
  lines.push(`export const ${name}: string = ${JSON.stringify(sql)};`);
}
writeFileSync(new URL("./src/sql.generated.ts", import.meta.url), lines.join("\n") + "\n");

// Startup checks need checksums, never SQL or the migration runner.
const hash = (text) => createHash("sha256").update(text).digest("hex");
const manifest = {
  core: [
    hash(sources.baseline + "\0" + sources.migration),
    hash(sources.quantityMigration),
    hash(sources.countMigration),
  ],
  catalog: [hash(sources.catalog)],
  costing: [hash(sources.costing)],
  production: [hash(sources.production)],
};
writeFileSync(
  new URL("./src/history.generated.ts", import.meta.url),
  lines[0] + "\nexport const history = " + JSON.stringify(manifest) + " as const;\n",
);
