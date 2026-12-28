import type { ReactNode, CSSProperties } from "react";
export function Storefront({
  name,
  accent,
  children,
}: {
  name: string;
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
          <a href="/menu">Menu</a>
          <a href="/schedule">Schedule</a>
          <a href="/admin">Admin</a>
        </nav>
      </header>
      <main>{children}</main>
      <footer>{name}</footer>
    </div>
  );
}
