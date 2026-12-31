import { notFound } from "next/navigation";
import { renderStorePage } from "./store-page.tsx";
import { storage } from "../lib/runtime.ts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Home · Food business" };
export default async function Home() {
  return renderStorePage(await storage(notFound), "home");
}
