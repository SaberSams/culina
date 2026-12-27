import "server-only";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createNextDashboardHost } from "@sabersams/culina-dashboard/server";
import { publicConfig } from "./config.ts";
import { storage } from "./runtime.ts";
import { verifySession } from "./auth.ts";

export async function dashboard() {
  const config = publicConfig();
  const { services, lookup } = await storage();
  return createNextDashboardHost({
    settings: config.settings,
    services,
    lookup,
    // Culina already requires an active owner for extension reads and mutations.
    authorizeExtension: async (actor) => actor.role === "owner",
    verifySession,
    requestOrigin: async () => (await headers()).get("origin"),
    origin: config.origin,
    revalidatePath,
    publicPaths: ["/", "/menu", "/schedule"],
  });
}
