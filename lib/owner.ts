import { draftFields, draftLimit, websiteChange } from "./website.ts";
import { changePages, pageAction, pageFields } from "./public-pages.ts";
import { isStorefrontPreset } from "./public-theme.ts";
import { setupChange, type SetupStep } from "./onboarding.ts";
import { neonId } from "./membership.ts";
import { runtimeBinding } from "./installation.ts";
import { prepareImage, type ImageEdit } from "./brand-images.ts";
import { createHmac } from "node:crypto";
import { resolvePrincipal, type Identity, type Lookup } from "./access.ts";
import type { Database } from "./db/index.ts";
import { checkInstallation } from "./db/installation.ts";
import { applyStorefrontPreset, modules, parseBusinessSettings } from "./business-settings.ts";
import {
  ConfigurationConflict,
  editConfiguration,
  readConfiguration,
  storagePlan,
} from "./configuration.ts";

type Context = {
  db: Database;
  lookup: Lookup;
  verifySession: () => Promise<Identity | null>;
  invalidate: () => void | Promise<void>;
  refreshWebsite?: (published: boolean, section: "website" | "pages") => void | Promise<void>;
  origin: string;
  key: Buffer;
};

export async function ownerContext(context: Context) {
  const verified = await context.verifySession();
  if (verified?.provider !== "account") return null;
  const actor = await resolvePrincipal(verified.provider, verified.subject, context.lookup);
  if (actor?.role !== "owner" || actor.actorId !== verified.subject) return null;
  const { db, origin, key, invalidate } = context;
  const sign = (kind: string, revision: number, target = "") =>
    createHmac("sha256", key)
      .update(JSON.stringify(["owner-form", origin, actor.actorId, kind, revision, target]))
      .digest("hex");
  const setupProof = (step: SetupStep, revision: number) =>
    sign("setup-" + step, revision, runtimeBinding() ?? origin);
  return {
    sign,
    setupProof,
    async advanceSetup(form: FormData) {
      const current = await db.transaction(readConfiguration);
      const { revision, settings } = current;
      const step = current.onboarding ?? "business";
      if (step === "complete" || form.get("revision") !== String(revision)) return "conflict";
      if (form.get("proof") !== setupProof(step, revision)) return "denied";
      let input;
      try {
        input = setupChange(settings, step, form);
      } catch {
        return "invalid";
      }
      try {
        const result = await editConfiguration(
          {
            db,
            verifySession: async () => verified,
            invalidate,
            onboarding: step,
          },
          revision,
          input,
        );
        return result.refreshed ? "saved" : "refresh";
      } catch (error) {
        if (error instanceof ConfigurationConflict) return "conflict";
        throw error;
      }
    },
    async read() {
      return db.transaction(async (tx) => {
        const current = await readConfiguration(tx);
        const { rows } = await tx.query(`SELECT github_id,role,active,n.subject,
 (SELECT coalesce(max(revision),0) FROM culina_config.access_audit) AS version
 FROM public.manager_accounts LEFT JOIN culina_config.neon_accounts n ON github_id=n.actor_id ORDER BY github_id`);
        const members = rows.map((row) => ({
          id: String(row.github_id),
          identity: row.subject ? String(row.subject) : "Unlinked account " + row.github_id,
          role: String(row.role),
          active: row.active === true,
          self: row.github_id === actor.actorId,
        }));
        if (!members.some((m) => m.self && m.active && m.role === "owner"))
          throw Error("Access changed");
        let healthy = true;
        try {
          await checkInstallation(tx, storagePlan(current.settings));
        } catch {
          healthy = false;
        }
        return { ...current, members, accessRevision: Number(rows[0]?.version), healthy };
      });
    },
    async save(form: FormData) {
      const field = (name: string) => String(form.get(name) ?? "");
      const kind = field("kind");
      const revision = Number(field("revision"));
      const website = kind === "draft" || kind === "publish" || kind === "withdraw";
      const pages = pageAction(kind);
      const access = kind === "add" || kind === "access";
      const target = field("target");
      const preset = field("preset");
      const upload = kind === "logo" || kind === "hero";
      const remove = kind === "remove-logo" || kind === "remove-hero";
      const allowed = [
        "kind",
        "revision",
        "proof",
        "confirm",
        ...(kind === "preset" ? ["preset"] : []),
        ...(kind === "pages-draft" ? pageFields : []),
        ...(kind === "draft"
          ? draftFields
          : upload
            ? ["image", "alt"]
            : access
              ? ["target", "targetRole", "status"]
              : kind === "profile"
                ? [
                    "name",
                    "timeZone",
                    "locale",
                    "accent",
                    "sidebar",
                    "email",
                    "phone",
                    "address",
                    "businessType",
                    "preferredUnits",
                    "paper",
                    "heading",
                  ]
                : kind === "modules"
                  ? modules
                  : []),
      ];
      for (const [name, value] of form)
        if (
          !allowed.includes(name) ||
          form.getAll(name).length !== 1 ||
          (name === "image"
            ? typeof value === "string"
            : typeof value !== "string" ||
              value.length > (kind === "draft" ? draftLimit(name) : 300))
        )
          return "invalid";
      if (
        !Number.isSafeInteger(revision) ||
        revision < 0 ||
        field("revision") !== String(revision) ||
        field("confirm") !== "yes" ||
        field("proof") !==
          sign(kind, revision, kind === "access" ? target : kind === "preset" ? preset : "")
      )
        return "invalid";
      if (access) {
        if (
          (kind === "add"
            ? !neonId(target) || field("status") !== "active"
            : !/^[1-9]\d{0,19}$/.test(target)) ||
          !["owner", "manager", "employee"].includes(field("targetRole")) ||
          !["active", "inactive"].includes(field("status"))
        )
          return "invalid";
        const result = await db.transaction(async (tx) => {
          await readConfiguration(tx);
          if (kind === "add") {
            const { rows } = await tx.query(
              "SELECT culina_config.add_neon_member($1,$2::uuid,$3,$4) AS result",
              [actor.actorId, target, field("targetRole"), revision],
            );
            return rows[0]?.result;
          }
          if (
            target === actor.actorId &&
            (field("targetRole") !== "owner" || field("status") !== "active")
          ) {
            // Serialize with change_access. A legacy owner without a Neon login
            // cannot take over when the last linked owner leaves.
            await tx.query("SELECT pg_advisory_xact_lock(1129663561, 286)");
            const other = await tx.query(
              `SELECT 1 FROM culina_config.neon_accounts me
                JOIN culina_config.neon_accounts n ON n.issuer=me.issuer AND n.actor_id<>me.actor_id
                JOIN public.manager_accounts a ON a.github_id=n.actor_id
                WHERE me.actor_id=$1 AND a.active AND a.role='owner' LIMIT 1`,
              [actor.actorId],
            );
            if (!other.rows.length) return "last";
          }
          const { rows } = await tx.query(
            "SELECT culina_config.change_access($1,$2,$3,$4,$5,$6) AS result",
            [
              actor.actorId,
              target,
              field("targetRole"),
              field("status") === "active",
              revision,
              false,
            ],
          );
          return rows[0]?.result;
        });
        if (result !== "saved")
          return result === "last" ? "last" : result === "conflict" ? "conflict" : "denied";
        try {
          await invalidate();
        } catch {
          return "refresh";
        }
        if (
          target === actor.actorId &&
          (field("targetRole") !== "owner" || field("status") !== "active")
        )
          return "exit";
        return "saved";
      }
      const current = await db.transaction(readConfiguration);
      if (current.revision !== revision) return "conflict";
      const settings = current.settings;
      let input;
      let image: ImageEdit | undefined;
      try {
        if (kind === "preset") {
          if (!isStorefrontPreset(preset)) return "invalid";
          input = applyStorefrontPreset(settings, preset);
        } else if (pages) {
          input = changePages(settings, kind, form);
        } else if (website) {
          input = parseBusinessSettings({
            ...settings,
            website: websiteChange(settings, kind, form),
          });
        } else if (upload || remove) {
          const slot = kind === "logo" || kind === "remove-logo" ? "logo" : "hero";
          const branding = { paper: "cream", heading: "system", ...settings.branding };
          if (remove) {
            if (!branding[slot]) return "conflict";
            delete branding[slot];
            image = { slot, upload: null };
          } else {
            const file = form.get("image");
            if (!file || typeof file === "string") return "image";
            image = await prepareImage(slot, file, field("alt"));
            if (!image.upload) return "image";
            branding[slot] = { id: image.upload.id, alt: image.upload.alt };
          }
          input = parseBusinessSettings({ ...settings, branding });
        } else if (kind === "modules") {
          if (
            field("overview") !== "on" ||
            modules.some((id) => form.has(id) && field(id) !== "on")
          )
            return "modules";
          input = parseBusinessSettings({
            ...settings,
            enabledModules: modules.filter((id) => form.has(id)),
          });
        } else if (kind === "profile") {
          // A profile already open during the upgrade may omit both new fields.
          const styled = form.has("heading") || form.has("paper");
          if (
            allowed.some(
              (name) => !form.has(name) && (styled || !["paper", "heading"].includes(name)),
            )
          )
            return "invalid";
          input = parseBusinessSettings({
            ...settings,
            ...(styled
              ? {
                  branding: {
                    ...settings.branding,
                    heading: field("heading"),
                    paper: field("paper"),
                  },
                }
              : {}),
            name: field("name"),
            businessType: field("businessType"),
            locale: field("locale"),
            timeZone: field("timeZone"),
            preferredUnits: field("preferredUnits"),
            theme: { accent: field("accent"), sidebar: field("sidebar") },
            contact: Object.fromEntries(
              ["email", "phone", "address"].filter((k) => field(k)).map((k) => [k, field(k)]),
            ),
          });
        } else return "invalid";
      } catch {
        return website ? "content" : upload ? "image" : kind === "modules" ? "modules" : "invalid";
      }
      try {
        const result = await editConfiguration(
          {
            db,
            verifySession: async () => verified,
            invalidate:
              (website || pages) && context.refreshWebsite
                ? () =>
                    context.refreshWebsite!(
                      kind !== "draft" && kind !== "pages-draft",
                      pages ? "pages" : "website",
                    )
                : invalidate,
          },
          revision,
          input,
          image,
        );
        return result.refreshed ? "saved" : "refresh";
      } catch (error) {
        if (error instanceof ConfigurationConflict) return "conflict";
        throw error;
      }
    },
  };
}
