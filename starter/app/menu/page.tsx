import { notFound } from "next/navigation";
import { renderStorePage } from "../store-page.tsx";
import { storage } from "../../lib/runtime.ts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Menu · Food business" };
export default async function Menu() {
  return renderStorePage(await storage(notFound), "menu");
}
