import type { ReactNode, CSSProperties } from "react";
import { publicConfig } from "../lib/config.ts";
export function Storefront({ children }: { children: ReactNode }) {
  const config = publicConfig();
  return (
    <div className="storefront" style={{ "--store-accent": config.accent } as CSSProperties}>
      <header className="store-nav">
        <a className="store-brand" href="/">
          {config.name}
        </a>
        <nav aria-label="Storefront">
          <a href="/menu">Menu</a>
          <a href="/schedule">Schedule</a>
          <a href="/admin">Admin</a>
        </nav>
      </header>
      <main>{children}</main>
      <footer>{config.name}</footer>
    </div>
  );
}
