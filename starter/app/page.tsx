import { Storefront } from "./public-shell.tsx";
import { storage } from "../lib/runtime.ts";
export const dynamic = "force-dynamic";
export default async function Home() {
  const { config, pages } = await storage();
  return (
    <Storefront
      pages={pages}
      name={config.name}
      theme={config.storefrontTheme}
      logo={config.publicLogo}
      view={{
        kind: "home",
        description: config.description,
        hero: config.publicHero,
        content: config.homepage,
      }}
    />
  );
}
