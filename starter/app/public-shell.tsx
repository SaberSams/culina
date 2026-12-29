import type { CSSProperties } from "react";
import type { Listing } from "@sabersams/culina-catalog";
import {
  assetPath,
  type BrandImage,
  resolvePublicTheme,
  type ThemeOptions,
  type PublicTheme,
} from "../lib/public-theme.ts";

type Pages = readonly ("home" | "menu" | "schedule")[];
type ProductCard = Pick<Listing, "id" | "category" | "name" | "description" | "statements"> & {
  variants: readonly Pick<
    Listing["variants"][number],
    "id" | "label" | "priceCents" | "available"
  >[];
};
type MarketCard = Readonly<{
  name: string;
  address: string;
  date: string;
  start: string;
  end: string;
}>;
export type PublicView =
  | { kind: "home"; description: string; hero?: BrandImage }
  | { kind: "menu"; products: readonly ProductCard[] }
  | { kind: "schedule"; timeZone: string; markets: readonly MarketCard[] };

type Identity = { name: string; pages: Pages };
type HeroProps = Identity & { description: string };

function HeroLinks({ pages }: { pages: Pages }) {
  return (
    <>
      {pages.includes("menu") && (
        <a className="store-button" href="/menu">
          Explore the menu
        </a>
      )}
      {pages.includes("schedule") && <a href="/schedule">Find us at a market</a>}
    </>
  );
}

const heroes = {
  classic: ({ name, pages, description }: HeroProps) => (
    <section className="store-hero" data-hero="classic">
      <p>Made with care</p>
      <h1>{name}</h1>
      <p>{description}</p>
      <HeroLinks pages={pages} />
    </section>
  ),
  centered: ({ name, pages, description }: HeroProps) => (
    <section className="store-hero" data-hero="centered">
      <header>
        <h1>{name}</h1>
        <p>{description}</p>
      </header>
      <HeroLinks pages={pages} />
    </section>
  ),
} satisfies Record<PublicTheme["slots"]["hero"], (props: HeroProps) => React.ReactElement>;

function Listings({
  view,
  layout,
}: {
  view: Exclude<PublicView, { kind: "home" }>;
  layout: PublicTheme["slots"]["listings"];
}) {
  if (view.kind === "menu") {
    const { products } = view;
    return (
      <>
        <h1>Menu</h1>
        {!products.length && <p>Our menu will be available soon.</p>}
        <div className="store-grid" data-layout={layout}>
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
                      : new Intl.NumberFormat("en-US", {
                          style: "currency",
                          currency: "USD",
                        }).format(variant.priceCents / 100)}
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
      </>
    );
  }
  const { markets, timeZone } = view;
  return (
    <>
      <h1>Upcoming markets</h1>
      <p>Times shown in {timeZone}.</p>
      {!markets.length && <p>Check back for upcoming events.</p>}
      <div className="store-grid" data-layout={layout}>
        {markets.map((event, index) => (
          <article className="store-card" key={event.date + event.name + index}>
            <time dateTime={event.date}>{event.date}</time>
            <h2>{event.name}</h2>
            <p>
              {event.start} – {event.end}
            </p>
            <p>{event.address}</p>
          </article>
        ))}
      </div>
    </>
  );
}

export function Storefront({
  name,
  logo,
  pages,
  view,
  theme,
}: Identity & { logo?: BrandImage; view: PublicView; theme?: ThemeOptions }) {
  const { tokens, slots } = resolvePublicTheme(theme);
  const Hero = heroes[slots.hero];
  return (
    <div
      className="storefront"
      data-paper={tokens.paper}
      data-heading={tokens.heading}
      style={{ "--store-accent": tokens.accent } as CSSProperties}
    >
      <header className="store-nav">
        <a className="store-brand" href="/">
          {logo && <img src={assetPath(logo.id)} alt={logo.alt} width={64} height={64} />}
          {name}
        </a>
        <nav aria-label="Storefront">
          {pages.map((page) =>
            page !== "menu" && page !== "schedule" ? null : (
              <a key={page} href={"/" + page}>
                {page === "menu" ? "Menu" : "Schedule"}
              </a>
            ),
          )}
          <a href="/admin">Admin</a>
        </nav>
      </header>
      <main>
        {view.kind === "home" ? (
          <div className={view.hero ? "store-feature" : undefined}>
            <Hero name={name} pages={pages} description={view.description} />
            {view.hero && <img src={assetPath(view.hero.id)} alt={view.hero.alt} />}
          </div>
        ) : (
          <Listings view={view} layout={slots.listings} />
        )}
      </main>
      <footer>{name}</footer>
    </div>
  );
}
