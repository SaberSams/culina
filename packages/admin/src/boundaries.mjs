/** CI-only audit. Never import filesystem code into browser bundles. */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createHash } from "node:crypto";

// Keep grandfathered SQL exact. A new statement in an otherwise allowed file must still fail.
export function auditSource(path, source, exceptions = {}) {
  const problems = [];
  for (const [, spec] of source.matchAll(/["'](@sabersams\/culina-[^"'\s]+)["']/g)) {
    if (spec.split("/").length > 3 || /\/(?:src|dist|internal|package\.json|\.\.)($|\/)/.test(spec))
      problems.push("private import " + spec);
  }
  if (/(?:\.\.\/)+(?:culina\/packages|vendor\/|node_modules\/@sabersams)/.test(source))
    problems.push("private filesystem import");
  if (
    /\b(?:function|class|const|let)\s+(?:createKitchen|createScanQueue|createPlanner|bindEditor|migrateApplication|resolvePrincipal|freezeCosts|reviewStatement|packageFactor|makePlan|saveLooseCount|scanContainer|validateSupplier|validateOrder|listingStore|scopedQuery|ownerAccess)\b/.test(
      source,
    )
  )
    problems.push("copied workflow");
  const statements = [];
  for (const [literal] of source.matchAll(
    /\x60(?:\\[\s\S]|[^\x60\\])*\x60|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,
  )) {
    if (
      /\b(?:select\s+[\s\S]*?\s+from\s+|insert\s+into\s+|delete\s+from\s+|update\s+[\w."$]+\s+set\s+|(?:alter|create|drop)\s+(?:table|schema|function|trigger|index)\s+)/i.test(
        literal,
      )
    )
      statements.push(literal);
  }
  if (statements.length) {
    const digest = createHash("sha256")
      .update(statements.join("\n").replace(/\r\n/g, "\n"))
      .digest("hex");
    const approval = exceptions[path];
    if (!approval?.owner || !approval.reason || approval.digest !== digest)
      problems.push("operational SQL " + digest);
  }
  return problems;
}
export function auditHost(root, exceptions) {
  const errors = [];
  for (const dir of ["app", "lib", "scripts"]) {
    const base = join(root, dir);
    for (const name of readdirSync(base, { recursive: true })) {
      if (!/\.[cm]?[jt]sx?$/.test(name) || /\.test\./.test(name)) continue;
      const file = join(base, name),
        path = relative(root, file).replaceAll("\\", "/");
      for (const issue of auditSource(path, readFileSync(file, "utf8"), exceptions))
        errors.push(path + " " + issue);
    }
  }
  if (errors.length) throw Error(errors.join("\n"));
}
