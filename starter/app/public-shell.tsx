import type { ReactNode, CSSProperties } from "react";
export function Storefront({
  name,
  pages,
  accent,
  children,
}: {
  name: string;
  pages: readonly ("home" | "menu" | "schedule")[];
  accent: string;
  children: ReactNode;
}) {
  return (
    <div className="storefront" style={{ "--store-accent": accent } as CSSProperties}>
      <header className="store-nav">
        <a className="store-brand" href="/">
          {name}
        </a>
        <nav aria-label="Storefront">
          {pages.map((page) =>
            page === "home" ? null : (
              <a key={page} href={"/" + page}>
                {page === "menu" ? "Menu" : "Schedule"}
              </a>
            ),
          )}
          <a href="/admin">Admin</a>
        </nav>
      </header>
      <main>{children}</main>
      <footer>{name}</footer>
    </div>
  );
}
