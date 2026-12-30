import type { PublicPage, WebsiteContent } from "../lib/business-settings.ts";
import type { CSSProperties } from "react";
import type { Listing } from "@sabersams/culina-catalog";
import {
  assetPath,
  weekdays,
  socialProfile,
  isStorefrontPreset,
  type StorefrontPreset,
  type BrandImage,
  resolvePublicTheme,
  type ThemeOptions,
  type PublicTheme,
} from "../lib/public-theme.ts";

type Pages = readonly PublicPage[];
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
  | { kind: "home"; description: string; hero?: BrandImage; content?: WebsiteContent }
  | { kind: "menu"; products: readonly ProductCard[] }
  | { kind: "schedule"; timeZone: string; markets: readonly MarketCard[] };

export type PagePreview = boolean | StorefrontPreset;
type Identity = { name: string; pages: Pages; pagePreview?: PagePreview };
type HeroProps = Identity & { description: string };

function destination(page: PublicPage, preview: PagePreview = false) {
  if (isStorefrontPreset(preview))
    return "/admin/settings/themes?preview=" + preview + "&page=" + page;
  if (preview === true) return "/admin/settings/pages?preview=" + page;
  return page === "home" ? "/" : "/" + page;
}

function PageLinks({
  pages,
  pagePreview,
  active,
}: Pick<Identity, "pages" | "pagePreview"> & { active?: PublicPage }) {
  return (
    <>
      {pages
        .filter((page) => page === "menu" || page === "schedule")
        .map((page, index) => (
          <a
            key={page}
            href={destination(page, pagePreview)}
            className={!active && index === 0 ? "store-button" : undefined}
            aria-current={page === active ? "page" : undefined}
          >
            {active
              ? page === "menu"
                ? "Menu"
                : "Schedule"
              : page === "menu"
                ? "Explore the menu"
                : "Find us at a market"}
          </a>
        ))}
    </>
  );
}

const heroes = {
  classic: ({ name, pages, description, pagePreview }: HeroProps) => (
    <section className="store-hero" data-hero="classic">
      <p>Made with care</p>
      <h1>{name}</h1>
      <p>{description}</p>
      <PageLinks pages={pages} pagePreview={pagePreview} />
    </section>
  ),
  centered: ({ name, pages, description, pagePreview }: HeroProps) => (
    <section className="store-hero" data-hero="centered">
      <header>
        <h1>{name}</h1>
        <p>{description}</p>
      </header>
      <PageLinks pages={pages} pagePreview={pagePreview} />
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
  pagePreview,
  view,
  theme,
}: Identity & { logo?: BrandImage; view: PublicView; theme?: ThemeOptions }) {
  const { preset, tokens, slots } = resolvePublicTheme(theme);
  const Hero = heroes[slots.hero];
  return (
    <div
      className="storefront"
      data-preset={preset}
      data-paper={tokens.paper}
      data-heading={tokens.heading}
      style={{ "--store-accent": tokens.accent } as CSSProperties}
    >
      <a className="store-skip" href="#store-content">
        Skip to content
      </a>
      <header className="store-nav">
        <a
          className="store-brand"
          href={destination("home", pagePreview)}
          aria-current={view.kind === "home" ? "page" : undefined}
        >
          {logo && <img src={assetPath(logo.id)} alt={logo.alt} width={64} height={64} />}
          <span>{name}</span>
        </a>
        <nav aria-label="Storefront">
          <PageLinks pages={pages} pagePreview={pagePreview} active={view.kind} />
          <a href="/admin">Admin</a>
        </nav>
      </header>
      <main id="store-content" tabIndex={-1}>
        {view.kind === "home" ? (
          <>
            <div className={view.hero ? "store-feature" : undefined}>
              <Hero
                name={view.content?.headline ?? name}
                pages={pages}
                pagePreview={pagePreview}
                description={view.content?.description ?? view.description}
              />
              {view.hero && <img src={assetPath(view.hero.id)} alt={view.hero.alt} />}
            </div>
            {view.content && <Visit content={view.content} />}
          </>
        ) : (
          <Listings view={view} layout={slots.listings} />
        )}
      </main>
      <footer>{name}</footer>
    </div>
  );
}

function Visit({ content }: { content: WebsiteContent }) {
  const { contact, locations, hours, timeZone, social } = content;
  const networks = ["instagram", "facebook"] as const;
  return (
    <div className="store-grid store-visit">
      {hours.length > 0 && (
        <section className="store-card">
          <h2>Weekly hours</h2>
          <p>Local time · {timeZone}</p>
          <dl>
            {weekdays.map((day, i) => {
              const shifts = hours.filter((h) => h.day === i + 1);
              return (
                <div key={day}>
                  <dt>{day}</dt>
                  <dd>
                    {shifts.length
                      ? shifts.map((h) => h.opens + "–" + h.closes).join(", ")
                      : "Closed"}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      )}
      {locations.length > 0 && (
        <section className="store-card">
          <h2>Where to find us</h2>
          <ul>
            {locations.map((location) => (
              <li key={location}>{location}</li>
            ))}
          </ul>
        </section>
      )}
      {(contact.email ||
        contact.phone ||
        contact.address ||
        social.instagram ||
        social.facebook) && (
        <section className="store-card">
          <h2>Contact</h2>
          {contact.address && <p>{contact.address}</p>}
          {contact.email && (
            <a href={"mailto:" + encodeURIComponent(contact.email).replace("%40", "@")}>
              {contact.email}
            </a>
          )}
          {contact.phone && (
            <a href={"tel:" + contact.phone.replace(/[^+0-9]/g, "")}>{contact.phone}</a>
          )}
          {networks.map(
            (network) =>
              social[network] && (
                <a key={network} rel="noreferrer" href={socialProfile(social[network], network)}>
                  {network === "instagram" ? "Instagram" : "Facebook"}
                </a>
              ),
          )}
        </section>
      )}
    </div>
  );
}
