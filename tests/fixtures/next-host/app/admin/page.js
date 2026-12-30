import { redirect } from "next/navigation";
import { dashboard } from "../../host.mjs";

export const dynamic = "force-dynamic";
export default async function Admin() {
  redirect((await dashboard.canEnter()) ? dashboard.overviewPath : "/admin/sign-in");
}
