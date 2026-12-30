import { readFileSync } from "node:fs";
import {
  migrateApplication,
  initialize,
  provision,
  initializeModules,
} from "@sabersams/culina-db/migrations";
import { configurationHistory, storagePlan } from "../../starter/lib/configuration.ts";
import { modules, upgradeBusinessSettings } from "../../starter/lib/business-settings.ts";
import { legacyPreferences } from "../../starter/lib/environment.ts";

// Build a genuine configuration prefix on a fresh disposable database.
export async function legacyConfiguration(db, runtimeRole, ownerGithubId, version) {
  const settings = upgradeBusinessSettings(legacyPreferences());
  await initialize(db, { kind: "fresh", runtimeRole });
  await provision(db, {
    ownerGithubId,
    locationId: settings.primaryLocationId,
    locationName: settings.locations[0].name,
  });
  const sources = configurationHistory.slice(0, version).map(([, name]) => ({
    name,
    sql: readFileSync(new URL("../../starter/scripts/migrations/" + name, import.meta.url), "utf8"),
  }));
  await migrateApplication(db, { schema: "culina_config", lockKey: [1129663561, 28], sources });
  await db.query(
    "INSERT INTO culina_config.configuration_audit(revision,event,actor,snapshot) VALUES(1,'import',current_user,$1)",
    [JSON.stringify(settings)],
  );
  await db.exec("INSERT INTO culina_config.business_settings(revision) VALUES (1)");
  await db.query(
    "INSERT INTO culina_config.module_activation(module,enabled,revision) SELECT id,true,1 FROM unnest($1::text[]) AS modules(id)",
    [modules],
  );
  await initializeModules(db, storagePlan(settings));
}
