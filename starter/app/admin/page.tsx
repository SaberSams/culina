import { modulePath } from "@sabersams/culina-admin/registry";
import { canEnter } from "../../lib/host.ts";
import { redirect } from "next/navigation";
import { verifySession } from "../../lib/auth.ts";
export const dynamic = "force-dynamic";
export default async function Admin() {
  const user = await verifySession();
  redirect(user && (await canEnter(user)) ? modulePath("overview") : "/admin/sign-in");
}
