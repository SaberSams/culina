import { notFound } from "next/navigation";
import type { PublicPage } from "../lib/business-settings.ts";
import type { createStorage } from "../lib/storage.ts";
import { Storefront, type PagePreview, type PublicView } from "./public-shell.tsx";

// The caller selects a trusted installation. Only the authenticated editor builds a preview.
export async function renderStorePage(
  { config, pages, publicView }: ReturnType<typeof createStorage>,
  kind: PublicPage,
  pagePreview: PagePreview = false,
) {
  if (!pages.includes(kind)) notFound();
  let view: PublicView;
  if (kind === "home") {
    view = {
      kind,
      description: config.description,
      hero: config.publicHero,
      content: config.homepage,
    };
  } else if (kind === "menu") {
    view = { kind, products: (await publicView(kind)).products };
  } else {
    view = { kind, markets: (await publicView(kind)).markets, timeZone: config.timeZone };
  }
  return (
    <Storefront
      pages={pages}
      name={config.name}
      theme={config.storefrontTheme}
      logo={config.publicLogo}
      view={view}
      pagePreview={pagePreview}
    />
  );
}
