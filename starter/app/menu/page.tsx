import { notFound } from "next/navigation";
import { Storefront } from "../public-shell.tsx";
import { storage } from "../../lib/runtime.ts";
import type { Listing } from "@sabersams/culina-catalog";
export const dynamic = "force-dynamic";
export default async function Menu() {
  const { config, pages, publicView } = await storage();
  if (!pages.includes("menu")) notFound();
  const products: Listing[] = (await publicView("menu")).products;
  return (
    <Storefront
      pages={pages}
      name={config.name}
      theme={config.storefrontTheme}
      logo={config.publicLogo}
      view={{ kind: "menu", products }}
    />
  );
}
