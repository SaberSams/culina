import { renderStorePage } from "../store-page.tsx";
import { storage } from "../../lib/runtime.ts";

export const dynamic = "force-dynamic";
export default async function Schedule() {
  return renderStorePage(await storage(), "schedule");
}
