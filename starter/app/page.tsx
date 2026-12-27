import { Storefront } from "./public-shell.tsx";
import { publicConfig } from "../lib/config.ts";
import { storage } from "../lib/runtime.ts";
export const dynamic = "force-dynamic";
export default async function Home() {
  const { name, description } = publicConfig();
  await storage();
  return (
    <Storefront>
      <section className="store-hero">
        <p>Made with care</p>
        <h1>{name}</h1>
        <p>{description}</p>
        <a className="store-button" href="/menu">
          Explore the menu
        </a>
        <a href="/schedule">Find us at a market</a>
      </section>
    </Storefront>
  );
}
