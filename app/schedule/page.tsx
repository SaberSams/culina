import { notFound } from "next/navigation";
import { renderStorePage } from "../store-page.tsx";
import { storage } from "../../lib/runtime.ts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Upcoming markets · Food business" };
export default async function Schedule() {
  return renderStorePage(await storage(notFound), "schedule");
}
