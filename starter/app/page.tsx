import { renderStorePage } from "./store-page.tsx";
import { storage } from "../lib/runtime.ts";

export const dynamic = "force-dynamic";
export default async function Home() {
  return renderStorePage(await storage(), "home");
}
