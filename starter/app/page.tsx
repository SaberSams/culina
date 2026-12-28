import { Storefront } from "./public-shell.tsx";
import { storage } from "../lib/runtime.ts";
export const dynamic = "force-dynamic";
export default async function Home() {
  const { config, pages } = await storage();
  return (
    <Storefront pages={pages} name={config.name} accent={config.accent}>
      <section className="store-hero">
        <p>Made with care</p>
        <h1>{config.name}</h1>
        <p>{config.description}</p>
        {pages.includes("menu") && (
          <a className="store-button" href="/menu">
            Explore the menu
          </a>
        )}
        {pages.includes("schedule") && <a href="/schedule">Find us at a market</a>}
      </section>
    </Storefront>
  );
}
