import { modulePath } from "@sabersams/culina-admin/registry";
import { redirect } from "next/navigation";
import { verifySession } from "../../lib/auth.ts";
export const dynamic = "force-dynamic";
export default async function Admin() {
  redirect((await verifySession()) ? modulePath("overview") : "/admin/sign-in");
}
