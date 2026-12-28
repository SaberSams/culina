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
    <Storefront pages={pages} name={config.name} accent={config.accent}>
      <h1>Menu</h1>
      {!products.length && <p>Our menu will be available soon.</p>}
      <div className="store-grid">
        {products.map((item) => (
          <article className="store-card" key={item.id}>
            <p>{item.category}</p>
            <h2>{item.name}</h2>
            <p>{item.description}</p>
            <ul>
              {item.variants.map((variant) => (
                <li key={variant.id}>
                  {variant.label} —{" "}
                  {variant.priceCents === null
                    ? "Ask for price"
                    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
                        variant.priceCents / 100,
                      )}
                  {!variant.available && " · Sold out"}
                </li>
              ))}
            </ul>
            {item.statements.map((statement) => (
              <p key={statement.kind}>{statement.text}</p>
            ))}
          </article>
        ))}
      </div>
    </Storefront>
  );
}
