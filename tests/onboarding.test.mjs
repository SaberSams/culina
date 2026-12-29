import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { migrateApplication, initialize, provision } from "@sabersams/culina-db/migrations";
import { installPlatform } from "../starter/scripts/configuration.ts";
import { ownerContext } from "../starter/lib/owner.ts";
import { modules, upgradeBusinessSettings } from "../starter/lib/business-settings.ts";
import { legacyPreferences } from "../starter/lib/environment.ts";
import {
  readConfiguration,
  editConfiguration,
  configurationHistory,
} from "../starter/lib/configuration.ts";

const subject = "101",
  user = { provider: "github", subject };
const profile = {
  name: "Juniper Bakery",
  businessType: "bakery",
  timeZone: "Asia/Manila",
  preferredUnits: "metric",
};
const choices = Object.fromEntries(
  modules.filter((id) => id !== "overview").map((id) => [id, id === "production" ? "on" : "off"]),
);
async function fixture(t, legacy = false) {
  const db = new PGlite();
  t.after(() => db.close());
  process.env.CULINA_INSTALLATION_ID = randomUUID();
  Object.assign(process.env, {
    BUSINESS_NAME: "Cedar Market",
    STOCK_LOCATION: "prep",
    BUSINESS_TIME_ZONE: "UTC",
    BUSINESS_ACCENT: "#195034",
    STOCK_NAME: "Prep room",
    BUSINESS_DESCRIPTION: "Weekly market",
    BUSINESS_CURRENCY: "USD",
    RECIPE_CATEGORY: "Breads",
  });
  await db.exec("CREATE ROLE fixture_runtime LOGIN");
  if (legacy) {
    await initialize(db, { kind: "fresh", runtimeRole: "fixture_runtime" });
    await provision(db, { ownerGithubId: subject, locationId: "prep", locationName: "Prep room" });
    const sources = configurationHistory.slice(0, 3).map(([, name]) => ({
      name,
      sql: readFileSync(new URL("../starter/scripts/migrations/" + name, import.meta.url), "utf8"),
    }));
    await migrateApplication(db, { schema: "culina_config", lockKey: [1129663561, 28], sources });
    const settings = upgradeBusinessSettings(legacyPreferences());
    await db.query(
      "INSERT INTO culina_config.configuration_audit(revision,event,actor,snapshot) VALUES(1,'import',current_user,$1)",
      [JSON.stringify(settings)],
    );
    await db.exec("INSERT INTO culina_config.business_settings(revision) VALUES (1)");
    await db.query(
      "INSERT INTO culina_config.module_activation(module,enabled,revision) SELECT id,true,1 FROM unnest($1::text[]) AS modules(id)",
      [modules],
    );
    await installPlatform(db, "fixture_runtime", { kind: "upgrade", importSettings: false });
  } else {
    await installPlatform(db, "fixture_runtime", { kind: "init", ownerGithubId: subject });
  }
  const context = {
    db,
    verifySession: async () => user,
    lookup: async () => ({ active: true, role: "owner", actorId: subject }),
    origin: "https://synthetic.example",
    key: randomBytes(32),
    invalidate: () => {},
  };
  const open = (overrides = {}) => ownerContext({ ...context, ...overrides });
  return { db, context, open };
}
function form(editor, step, revision, data) {
  const result = new FormData();
  for (const [field, value] of Object.entries({
    confirm: "yes",
    proof: editor.setupProof(step, revision),
    revision: String(revision),
    ...data,
  }))
    result.append(field, value);
  return result;
}

test("upgrade preserves earlier choices, every save resumes, unrelated edits keep progress and completion is final", async (t) => {
  const { db, open, context } = await fixture(t, true);
  const initial = await readConfiguration(db);
  assert.equal(initial.revision, 1);
  assert.equal(initial.settings.name, "Cedar Market");
  assert.equal(initial.onboarding, undefined);
  await db.exec("SET ROLE fixture_runtime");
  const editor = await open();
  const first = form(editor, "business", 1, profile);
  assert.equal(await editor.advanceSetup(first), "saved");
  assert.equal(await editor.advanceSetup(first), "conflict");
  const theme = await (await open()).read();
  assert.equal(theme.onboarding, "theme");
  assert.deepEqual(theme.settings, { ...initial.settings, ...profile });
  const stale = form(editor, "theme", 2, { preset: "food-truck" });
  await editConfiguration(context, 2, {
    ...theme.settings,
    contact: { email: "owner@example.test" },
  });
  assert.equal(await editor.advanceSetup(stale), "conflict");
  assert.equal((await editor.read()).onboarding, "theme");
  const retry = await open({
    invalidate: () => {
      throw Error("interrupted refresh");
    },
  });
  assert.equal(await retry.advanceSetup(form(retry, "theme", 3, { preset: "bakery" })), "refresh");
  const before = await (await open()).read();
  assert.equal(before.onboarding, "modules");
  assert.equal(before.settings.website.preset, "bakery");
  const incomplete = form(editor, "modules", 4, choices);
  incomplete.delete("costing");
  assert.equal(await editor.advanceSetup(incomplete), "invalid");
  const finish = form(editor, "modules", 4, choices);
  assert.equal(await editor.advanceSetup(finish), "saved");
  assert.equal(await editor.advanceSetup(finish), "conflict");
  const after = await (await open()).read();
  assert.equal(after.onboarding, "complete");
  assert.deepEqual(after.settings, {
    ...before.settings,
    enabledModules: ["overview", "production"],
  });
  assert.equal(after.settings.contact.email, "owner@example.test");
  assert.deepEqual(
    (
      await db.query(
        "SELECT onboarding_step FROM culina_config.configuration_audit ORDER BY revision",
      )
    ).rows.map((r) => r.onboarding_step),
    [null, "theme", "theme", "modules", "complete"],
  );
  await assert.rejects(
    db.exec("UPDATE culina_config.configuration_audit SET onboarding_step=NULL"),
    /permission denied/,
  );
});
test("setup refusals, rollback, suspension and cross-installation proofs cannot advance progress", async (t) => {
  const { db, open } = await fixture(t);
  for (const role of ["manager", "employee"])
    assert.equal(
      await open({ lookup: async () => ({ role, active: true, actorId: subject }) }),
      null,
    );
  assert.equal(await open({ verifySession: async () => null }), null);
  const editor = await open();
  const initial = await readConfiguration(db);
  const make = () => form(editor, "business", 1, profile);
  const bound = process.env.CULINA_INSTALLATION_ID;
  const pending = make();
  process.env.CULINA_INSTALLATION_ID = randomUUID();
  assert.equal(await editor.advanceSetup(pending), "denied");
  process.env.CULINA_INSTALLATION_ID = bound;
  assert.equal(await editor.advanceSetup(form(editor, "modules", 1, choices)), "denied");
  for (const [field, value] of [
    ["actor", "101"],
    ["step", "complete"],
    ["revision", "1"],
    ["name", "extra"],
    ["role", "owner"],
  ]) {
    const bad = make();
    bad.append(field, value);
    assert.equal(await editor.advanceSetup(bad), "invalid");
  }
  const invalid = make();
  invalid.set("timeZone", "not-a-zone");
  assert.equal(await editor.advanceSetup(invalid), "invalid");
  await db.exec(
    "ALTER TABLE culina_config.configuration_audit ADD CONSTRAINT stop_save CHECK (revision=1)",
  );
  await assert.rejects(editor.advanceSetup(make()), /stop_save/);
  await db.exec("ALTER TABLE culina_config.configuration_audit DROP CONSTRAINT stop_save");
  await db.exec("UPDATE manager_accounts SET active=false");
  await assert.rejects(editor.advanceSetup(make()), /Owner access required/);
  await assert.rejects(editor.read(), /Access changed/);
  assert.deepEqual(await readConfiguration(db), initial);
});
