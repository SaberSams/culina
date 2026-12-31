import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { exampleMode } from "../lib/deployment.mjs";
import { runtimeBinding } from "../lib/installation.ts";
import { openExample } from "../lib/example.ts";
import { member } from "../lib/membership.ts";
import { linkAccount } from "../scripts/initialize.ts";
import { installPlatform } from "../scripts/configuration.ts";
import { PGlite } from "@electric-sql/pglite";
import { databaseUrl } from "../lib/config.ts";

test("there is one app and one dependency graph", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pkg.workspaces, undefined);
  assert.equal(pkg.scripts.build, "next build --webpack");
  assert.ok(pkg.dependencies["@neon/auth"]);
  for (const path of ["apps/demo", "starter", "packages", "vercel.json"])
    assert.equal(existsSync(path), false);
  assert.doesNotMatch(
    readFileSync("package-lock.json", "utf8"),
    /npm\.pkg\.github|@sabersams|file:culina/,
  );
});
test("only a clean installation can serve synthetic data", () => {
  assert.ok(exampleMode({ VERCEL_ENV: "preview" }));
  for (const DATABASE_URL of ["", "garbage", "postgres://bad"])
    assert.equal(exampleMode({ DATABASE_URL }), false);
  for (const key of [
    "NEON_AUTH_BASE_URL",
    "PGPASSWORD",
    "CULINA_INSTALLATION_ID",
    "NEON_AUTH_COOKIE_SECRET",
    "MIGRATION_DATABASE_URL",
    "DATABASE_URL_UNPOOLED",
  ])
    assert.throws(() => exampleMode({ [key]: "fixture" }), /Incomplete/);
});
test("the example database loads actual kitchen, pricing, menu and market records without accepting writes", async (t) => {
  const site = await openExample();
  t.after(() => site.close());
  assert.equal((await site.kitchen.listCards()).length, 2);
  assert.equal((await site.kitchen.listIngredients(false)).length, 6);
  assert.equal((await site.prices.history()).length, 6);
  const view = await site.publicView();
  assert.equal(view.products.length, 2);
  assert.equal(view.markets.length, 2);
  assert.equal(await site.lookup({ provider: "account", subject: "1" }), null);
  await assert.rejects(site.pool.connect(), /read-only/);
  await assert.rejects(site.pool.query("DELETE FROM public.recipe_cards"), /read-only/);
});
test("a prepared URL carries its own target binding and never overrides a conflicting pin", () => {
  const id = "10000000-0000-4000-8000-000000000001";
  process.env.DATABASE_URL =
    "postgresql://runtime:fixture@ep-local.us-east-1.aws.neon.tech/db?sslmode=require&application_name=culina-" +
    id;
  assert.equal(runtimeBinding(), id);
  assert.match(databaseUrl("DATABASE_URL"), /verify-full/);
  process.env.CULINA_INSTALLATION_ID = "20000000-0000-4000-8000-000000000001";
  assert.throws(() => runtimeBinding(), /Conflicting/);
  delete process.env.CULINA_INSTALLATION_ID;
  delete process.env.DATABASE_URL;
});
test("only the verified user from the linked Neon branch resolves to the historical actor", async (t) => {
  const db = await PGlite.create();
  t.after(() => db.close());
  await db.exec("CREATE ROLE runtime LOGIN");
  await installPlatform(db, "runtime", { kind: "init", ownerActorId: "612" });
  const issuer = "https://shop.example/db/auth";
  const id = "00000000-0000-4000-8000-000000000002";
  const user = { id, emailVerified: true };
  assert.equal(await member(db, issuer, user), null);
  for (let i = 0; i < 2; i++)
    await db.transaction((tx) => linkAccount(tx, "612", { issuer, subject: id }));
  await assert.rejects(
    db.transaction((tx) => linkAccount(tx, "612", { issuer, subject: crypto.randomUUID() })),
  );
  await db.exec("SET ROLE runtime");
  assert.deepEqual(await member(db, issuer, user), { provider: "account", subject: "612" });
  assert.equal(await member(db, issuer, { ...user, emailVerified: false }), null);
  assert.equal(await member(db, "https://other.example/db/auth", user), null);
  assert.equal(await member(db, issuer, { ...user, id: "612" }), null);
  await assert.rejects(db.exec("DELETE FROM culina_config.neon_accounts"), /permission denied/);
  await db.exec("RESET ROLE; UPDATE manager_accounts SET active=false");
  assert.equal(await member(db, issuer, user), null);
});
