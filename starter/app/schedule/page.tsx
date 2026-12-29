import { notFound } from "next/navigation";
import { Storefront } from "../public-shell.tsx";
import { storage } from "../../lib/runtime.ts";
import type { market } from "@sabersams/culina-catalog/listings";
export const dynamic = "force-dynamic";
export default async function Schedule() {
  const { config, pages, publicView } = await storage();
  if (!pages.includes("schedule")) notFound();
  const markets: ReturnType<typeof market>[] = (await publicView("schedule")).markets;
  return (
    <Storefront
      pages={pages}
      name={config.name}
      theme={config.storefrontTheme}
      logo={config.publicLogo}
      view={{ kind: "schedule", markets, timeZone: config.timeZone }}
    />
  );
}
