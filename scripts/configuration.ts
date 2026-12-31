import { readFileSync } from "node:fs";
import { moduleStores } from "../lib/admin/registry.ts";
import type { Database, Session } from "../lib/db/index.ts";
import { checkInstallation } from "../lib/db/installation.ts";
import {
  initialize,
  initializeModules,
  migrateApplication,
  provision,
} from "../lib/db/migrations.ts";
import {
  modules,
  upgradeBusinessSettings,
  type BusinessSettings,
} from "../lib/business-settings.ts";
import { configurationHistory, readConfiguration, storagePlan } from "../lib/configuration.ts";
import { legacyPreferences } from "../lib/environment.ts";

export class ImportRequired extends Error {
  constructor() {
    super(
      "Explicit legacy settings import required. Review the original business preferences and run db:upgrade -- --import-settings.",
    );
  }
}

export type Setup =
  { kind: "init"; ownerActorId: string } | { kind: "upgrade"; importSettings: boolean };

// Compose the existing helpers on the operator's single outer transaction and lease.
// Failures propagate to that owner. No nested BEGIN, COMMIT or pool checkout.
export function onSession(tx: Session): Database {
  return { transaction: (work) => work(tx) };
}

/** Also usable after a host-specific adoption has verified its own core and grants. */
export async function migrateConfiguration(tx: Session, setup: Setup, deferOwner = false) {
  const applied = await migrateApplication(onSession(tx), {
    schema: "culina_config",
    lockKey: [1129663561, 28],
    sources: configurationHistory.map(([, name]) => ({
      name,
      sql: readFileSync(new URL("./migrations/" + name, import.meta.url), "utf8"),
    })),
  });
  const first = applied.includes(configurationHistory[0][1]);
  if (first && setup.kind === "upgrade" && !setup.importSettings) throw new ImportRequired();

  // Only the transaction installing 001 can import revision one. A missing row
  // on an installed schema is corruption, including on an explicit import retry.
  const settings = first
    ? upgradeBusinessSettings(legacyPreferences())
    : (await readConfiguration(tx)).settings;
  const locationId = settings.primaryLocationId;
  if (setup.kind === "init") {
    await provision(onSession(tx), {
      ownerActorId: setup.ownerActorId,
      deferOwner,
      locationId,
      locationName: settings.locations.find((location) => location.id === locationId)!.name,
    });
  }
  await checkInstallation(tx, { locationId, modules: ["overview"] });
  if (first) {
    await tx.query(
      `INSERT INTO culina_config.configuration_audit(revision,event,actor,snapshot)
        VALUES (1,'import',current_user,$1::jsonb)`,
      [JSON.stringify(settings)],
    );
    await tx.exec("INSERT INTO culina_config.business_settings(revision) VALUES (1)");
    await tx.query(
      `INSERT INTO culina_config.module_activation(module,enabled,revision)
        SELECT id, id=ANY($2::text[]), 1 FROM unnest($1::text[]) AS modules(id)`,
      [modules, settings.enabledModules],
    );
  }
  return readConfiguration(tx);
}

export async function installPlatform(db: Database, runtimeRole: string, setup: Setup) {
  return db.transaction(async (tx) => {
    const scoped = onSession(tx);
    await initialize(scoped, { kind: "fresh", runtimeRole });
    const { settings } = await migrateConfiguration(tx, setup);
    await installStorage(tx, runtimeRole, settings);
  });
}

export async function installStorage(tx: Session, runtimeRole: string, settings: BusinessSettings) {
  if (!/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/.test(runtimeRole)) throw Error("Invalid runtime role");
  const scoped = onSession(tx);
  // Keep the complete existing storage footprint even if an owner hides a screen.
  await initializeModules(scoped, {
    ...storagePlan(settings),
    modules: ["overview", ...moduleStores(modules)],
  });

  const role = '"' + runtimeRole + '"';
  await tx.exec(`GRANT USAGE ON SCHEMA operations,culina_config TO ${role};
      GRANT SELECT ON operations.culina_modules,operations.listings,operations.ingredient_prices,operations.production TO ${role};
      GRANT INSERT,UPDATE ON operations.listings,operations.production TO ${role};
      GRANT INSERT ON operations.ingredient_prices TO ${role};
      GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA operations TO ${role};
      GRANT SELECT,INSERT,DELETE ON culina_config.brand_assets TO ${role};
      GRANT SELECT ON culina_config.neon_accounts TO ${role};
      GRANT EXECUTE ON FUNCTION culina_config.add_neon_member(text,uuid,text,integer) TO ${role};
      GRANT SELECT(revision) ON culina_config.access_audit TO ${role};
      GRANT EXECUTE ON FUNCTION culina_config.change_access(text,text,text,boolean,integer,boolean) TO ${role};
      GRANT SELECT ON culina_config.schema_migrations,culina_config.business_settings,culina_config.module_activation TO ${role};
      GRANT UPDATE(revision) ON culina_config.business_settings TO ${role};
      GRANT UPDATE(enabled,revision) ON culina_config.module_activation TO ${role};
      GRANT SELECT(revision,snapshot,onboarding_step),INSERT(revision,actor,snapshot,onboarding_step) ON culina_config.configuration_audit TO ${role}`);
  await checkInstallation(tx, storagePlan(settings));
}
