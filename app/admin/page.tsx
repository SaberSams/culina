import { modulePath } from "../../lib/admin/registry.ts";
import { canEnter } from "../../lib/host.ts";
import { redirect } from "next/navigation";
import { verifySession } from "../../lib/auth.ts";
import { storage } from "../../lib/runtime.ts";
import { readConfiguration } from "../../lib/configuration.ts";

export const dynamic = "force-dynamic";
export default async function Admin() {
  const user = await verifySession();
  if (!user || !(await canEnter(user))) redirect("/admin/sign-in");
  if (user.provider === "account") {
    const { lookup, pool } = await storage();
    const account = await lookup(user);
    if (account?.active && account.role === "owner" && account.actorId === user.subject) {
      const { revision, onboarding } = await readConfiguration(pool);
      // Resume a guided edit, but leave established profiles on their dashboard.
      if (revision === 1 || onboarding === "theme" || onboarding === "modules")
        redirect("/admin/setup");
    }
  }
  redirect(modulePath("overview"));
}
