import "server-only";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createNextDashboardHost } from "@sabersams/culina-dashboard/server";
import { invalidateViews } from "@sabersams/culina-admin";
import { canonicalOrigin } from "./environment.ts";
import { editConfiguration } from "./configuration.ts";
import { invalidateConfiguration, storage } from "./runtime.ts";
import { verifySession } from "./auth.ts";

import { authConfig } from "./config.ts";
import { ownerContext } from "./owner.ts";
import { publicPaths, websitePaths } from "./public-pages.ts";

export function dashboard() {
  return bindDashboard(verifySession);
}
export async function canEnter(user: NonNullable<Awaited<ReturnType<typeof verifySession>>>) {
  return (await bindDashboard(async () => user)).canEnter();
}
async function bindDashboard(verify: typeof verifySession) {
  const { config, services, lookup } = await storage(notFound);
  return createNextDashboardHost({
    settings: config.settings,
    services,
    lookup,
    // Culina already requires an active owner for extension reads and mutations.
    authorizeExtension: async (actor) => actor.role === "owner",
    verifySession: verify,
    requestOrigin: async () => (await headers()).get("origin"),
    origin: config.origin,
    revalidatePath,
    publicPaths,
    ownerSettings: true,
  });
}

function refreshOwnerViews() {
  invalidateConfiguration();
  invalidateViews(revalidatePath);
  for (const path of [...publicPaths, "/admin/settings"]) revalidatePath(path);
}

export async function owner() {
  const user = await verifySession();
  if (!user) return null;
  const { db, lookup } = await storage(notFound);
  const { origin, key } = authConfig();
  return ownerContext({
    db,
    lookup,
    origin,
    key,
    verifySession: async () => user,
    refreshWebsite(published, section) {
      invalidateConfiguration();
      for (const path of websitePaths(published, section)) revalidatePath(path);
    },
    invalidate: refreshOwnerViews,
  });
}

export async function saveBusinessSettings(expectedRevision: number, input: unknown) {
  if ((await headers()).get("origin") !== canonicalOrigin()) throw Error("Invalid request origin");
  const { db } = await storage(notFound);
  return editConfiguration(
    {
      db,
      verifySession,
      invalidate: refreshOwnerViews,
    },
    expectedRevision,
    input,
  );
}
