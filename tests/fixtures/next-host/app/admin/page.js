import { redirect } from "next/navigation";
import { dashboard } from "../../host.mjs";

export const dynamic = "force-dynamic";
export default function Admin() {
  redirect(dashboard.overviewPath);
}
