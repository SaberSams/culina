import type { ImageEdit } from "./brand-images.ts";
import { moduleStores } from "./admin/registry.ts";
import { identity, type Identity } from "./access.ts";
import type { Database, Session } from "./db/index.ts";
import { checkInstallation, installationPlan, type Installation } from "./db/installation.ts";
import { modules, parseBusinessSettings, type BusinessSettings } from "./business-settings.ts";
import { checkpoint, nextStep, type SetupStep } from "./onboarding.ts";

// Same ordered manifest as the operator. Runtime never imports SQL or migration code.
export const configurationHistory = [
  [
    "001",
    "001_business_settings.sql",
    "ec3701ebff1c6689ac11a6a0b62386015f88bff27d19ceaf6c0cb57280cd4e62",
  ],
  ["002", "002_access.sql", "580b6ca7e9b02166d3c277f77c14a3454cc6660bdbb86ada041cbb4736da1c31"],
  [
    "003",
    "003_public_brand_assets.sql",
    "5dca0796eadd8f8c2b46a0606b8c991c8dd7c814c905c0cb8a9ed8f9be7d2fcd",
  ],
  ["004", "004_onboarding.sql", "b174fb861d8a8dbff26498190b7b0f86359367bafd246ffac088b8455e00dd69"],
  [
    "005",
    "005_neon_accounts.sql",
    "174582584f07c9aaea6b5e97516b0d9066299c65d49277c2ea4b502b8d1c5983",
  ],
] as const;

export function storagePlan(settings: BusinessSettings): Installation {
  const plan = {
    locationId: settings.primaryLocationId,
    schema: "operations",
    modules: settings.enabledModules,
  };
  // The standalone database package checks its supported stores independently.
  const stores = moduleStores(plan.modules);
  const { required } = installationPlan(plan);
  if (stores.length !== required.length || stores.some((store) => !required.includes(store)))
    throw Error("Incompatible module storage plan");
  return plan;
}

export class InvalidConfiguration extends Error {}

/** Read the head, snapshot and activation set at one PostgreSQL statement snapshot. */
export async function readConfiguration(session: Pick<Session, "query">) {
  const { rows } = await session.query(
    `SELECT b.revision, a.snapshot, a.onboarding_step,
       (SELECT jsonb_object_agg(module, enabled) FROM culina_config.module_activation
          HAVING count(*) = $2 AND bool_and(revision IS NOT DISTINCT FROM b.revision)) AS activation
     FROM culina_config.business_settings b
     JOIN culina_config.configuration_audit a USING (revision)
     JOIN public.culina_stock_location s ON s.location_id = a.snapshot->>'primaryLocationId'
     WHERE b.singleton AND b.revision = (SELECT max(revision) FROM culina_config.configuration_audit)
       AND (SELECT id::text FROM culina_config.brand_assets WHERE slot='logo')
           IS NOT DISTINCT FROM (a.snapshot->'branding'->'logo'->>'id')
       AND (SELECT id::text FROM culina_config.brand_assets WHERE slot='hero')
           IS NOT DISTINCT FROM (a.snapshot->'branding'->'hero'->>'id')
       AND (SELECT jsonb_agg(jsonb_build_array(version,name,checksum) ORDER BY version)
              FROM culina_config.schema_migrations) = $1::jsonb`,
    [JSON.stringify(configurationHistory), modules.length],
  );
  const row = rows[0];
  if (
    rows.length !== 1 ||
    typeof row?.revision !== "number" ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 1
  )
    throw new InvalidConfiguration("Missing or incompatible business configuration");
  let settings: BusinessSettings;
  try {
    settings = parseBusinessSettings(row.snapshot);
    // Validate the saved plan even on a warm worker. During operator setup the
    // physical stores may still be pending, so this check must be side-effect free.
    storagePlan(settings);
  } catch (cause) {
    throw new InvalidConfiguration("Invalid saved business settings", { cause });
  }
  const flags = row.activation as Record<string, unknown> | null;
  if (
    !flags ||
    Object.keys(flags).length !== modules.length ||
    modules.some((key) => flags[key] !== settings.enabledModules.includes(key))
  )
    throw new InvalidConfiguration("Inconsistent module activation");
  const progress = checkpoint(row.onboarding_step);
  if (!progress) throw new InvalidConfiguration("Invalid onboarding checkpoint");
  return Object.freeze({
    revision: row.revision,
    settings,
    ...(progress === "business" ? {} : { onboarding: progress }),
  });
}

export class ConfigurationConflict extends Error {
  constructor() {
    super("Business settings have changed. Reload before saving.");
  }
}

type Editor = {
  db: Database;
  verifySession: () => Promise<Identity | null>;
  invalidate: () => void | Promise<void>;
  onboarding?: SetupStep;
};

/** Bind the trusted installation and session verifier on the server, never in form data. */
export async function editConfiguration(
  { db, verifySession, invalidate, onboarding }: Editor,
  expectedRevision: number,
  input: unknown,
  image?: ImageEdit,
) {
  const verified = await verifySession();
  const actor = identity(verified?.provider, verified?.subject);
  if (actor?.provider !== "account") throw Error("Owner access required");
  if (
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 1 ||
    expectedRevision >= 2147483647
  )
    throw Error("Invalid configuration revision");

  const revision = await db.transaction(async (tx) => {
    // A concurrent revocation must finish before this check or wait for this commit.
    const owner = await tx.query(
      "SELECT 1 FROM public.manager_accounts WHERE github_id=$1 AND active AND role='owner' FOR SHARE",
      [actor.subject],
    );
    if (owner.rows.length !== 1) throw Error("Owner access required");
    const current = await readConfiguration(tx);
    if (current.revision !== expectedRevision) throw new ConfigurationConflict();
    if (onboarding && onboarding !== (current.onboarding ?? "business"))
      throw new ConfigurationConflict();
    const progress = onboarding ? nextStep[onboarding] : (current.onboarding ?? null);
    const settings = parseBusinessSettings(input);
    for (const slot of ["logo", "hero"] as const) {
      const expected = image?.slot === slot ? image.upload : current.settings.branding?.[slot];
      const saved = settings.branding?.[slot];
      if (expected?.id !== saved?.id || expected?.alt !== saved?.alt)
        throw Error("Image change requires a verified upload");
    }
    if (settings.primaryLocationId !== current.settings.primaryLocationId)
      throw Error("Cannot change the installed primary location");
    const proposed = storagePlan(settings);
    // Check both sides once on this lease. Hiding a damaged store cannot bypass validation.
    // This union is for schema checks only. Persist exactly the requested screens below.
    await checkInstallation(tx, {
      ...proposed,
      modules: [...new Set([...current.settings.enabledModules, ...proposed.modules])],
    });

    const next = expectedRevision + 1;
    const updated = await tx.query(
      `UPDATE culina_config.business_settings SET revision=$1
        WHERE singleton AND revision=$2 RETURNING revision`,
      [next, expectedRevision],
    );
    if (updated.rows.length !== 1) throw new ConfigurationConflict();
    await tx.query(
      `UPDATE culina_config.module_activation SET revision=$1, enabled=(module=ANY($2::text[]))
        WHERE revision=$3`,
      [next, settings.enabledModules, expectedRevision],
    );
    if (image) {
      const { replaceImage } = await import("./brand-images.ts");
      await replaceImage(tx, image);
    }
    const audit = await tx.query(
      `INSERT INTO culina_config.configuration_audit(revision,actor,snapshot,onboarding_step)
       VALUES ($1,$2,$3::jsonb,$4) RETURNING snapshot = $3::jsonb AS matches`,
      [next, actor.subject, JSON.stringify(settings), progress],
    );
    if (audit.rows[0]?.matches !== true) throw Error("Inconsistent configuration snapshot");
    const saved = await readConfiguration(tx);
    if (saved.revision !== next || (saved.onboarding ?? null) !== progress)
      throw Error("Inconsistent configuration revision");
    return next;
  });

  // A refresh failure cannot roll back an accepted edit. Never invite a blind replay.
  try {
    await invalidate();
    return { revision, refreshed: true };
  } catch {
    return { revision, refreshed: false };
  }
}
