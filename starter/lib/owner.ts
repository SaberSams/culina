import { createHmac } from "node:crypto";
import { resolvePrincipal, type Identity, type Lookup } from "@sabersams/culina-auth";
import type { Database } from "@sabersams/culina-db";
import { checkInstallation } from "@sabersams/culina-db/installation";
import { modules, parseBusinessSettings } from "./business-settings.ts";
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
  origin: string;
  key: Buffer;
};

export async function ownerContext(context: Context) {
  const verified = await context.verifySession();
  if (verified?.provider !== "github") return null;
  const actor = await resolvePrincipal(verified.provider, verified.subject, context.lookup);
  if (actor?.role !== "owner" || actor.actorId !== verified.subject) return null;
  const { db, origin, key, invalidate } = context;
  const sign = (kind: string, revision: number, target = "") =>
    createHmac("sha256", key)
      .update(JSON.stringify(["owner-form", origin, actor.actorId, kind, revision, target]))
      .digest("hex");
  return {
    sign,
    async read() {
      return db.transaction(async (tx) => {
        const current = await readConfiguration(tx);
        const { rows } = await tx.query(`SELECT github_id,role,active,
 (SELECT coalesce(max(revision),0) FROM culina_config.access_audit) AS version
 FROM public.manager_accounts ORDER BY github_id`);
        const members = rows.map((row) => ({
          id: String(row.github_id),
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
      const access = kind === "add" || kind === "access";
      const target = field("target");
      const allowed = [
        "kind",
        "revision",
        "proof",
        "confirm",
        ...(access
          ? ["target", "targetRole", "status"]
          : kind === "profile"
            ? [
                "name",
                "description",
                "timeZone",
                "locale",
                "accent",
                "sidebar",
                "email",
                "phone",
                "address",
                "businessType",
                "preferredUnits",
              ]
            : kind === "modules"
              ? modules
              : []),
      ];
      for (const [name, value] of form)
        if (
          !allowed.includes(name) ||
          form.getAll(name).length !== 1 ||
          typeof value !== "string" ||
          value.length > 300
        )
          return "invalid";
      if (
        !Number.isSafeInteger(revision) ||
        revision < 0 ||
        field("revision") !== String(revision) ||
        field("confirm") !== "yes" ||
        field("proof") !== sign(kind, revision, kind === "access" ? target : "")
      )
        return "invalid";
      if (access) {
        if (
          !/^[1-9]\d{0,19}$/.test(target) ||
          !["owner", "manager", "employee"].includes(field("targetRole")) ||
          !["active", "inactive"].includes(field("status"))
        )
          return "invalid";
        const result = await db.transaction(async (tx) => {
          await readConfiguration(tx);
          const { rows } = await tx.query(
            "SELECT culina_config.change_access($1,$2,$3,$4,$5,$6) AS result",
            [
              actor.actorId,
              target,
              field("targetRole"),
              field("status") === "active",
              revision,
              kind === "add",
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
      try {
        if (kind === "modules") {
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
          if (allowed.some((name) => !form.has(name))) return "invalid";
          input = parseBusinessSettings({
            ...settings,
            name: field("name"),
            website: { description: field("description") },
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
        return kind === "modules" ? "modules" : "invalid";
      }
      try {
        const result = await editConfiguration(
          { db, verifySession: async () => verified, invalidate },
          revision,
          input,
        );
        return result.refreshed ? "saved" : "refresh";
      } catch (error) {
        if (error instanceof ConfigurationConflict) return "conflict";
        throw error;
      }
    },
  };
}
