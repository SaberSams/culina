import { useId, type CSSProperties, type ReactNode } from "react";

// Choose the higher-contrast foreground for each configured surface.
function foreground(hex: string) {
  const linear = (start: number) => {
    const v = parseInt(hex.slice(start, start + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5) > 0.179 ? "#000" : "#fff";
}
type Theme = { accent: string; sidebar: string };
export function AdminTheme({ theme, children }: { theme: Theme; children: ReactNode }) {
  const style = {
    "--admin-accent-text": foreground(theme.accent),
    "--admin-sidebar-text": foreground(theme.sidebar),
    "--admin-accent": theme.accent,
    "--admin-sidebar": theme.sidebar,
  } as CSSProperties;
  return (
    <div className="admin-root" style={style}>
      {children}
    </div>
  );
}

type DashboardProps = {
  brand: string;
  logo?: string | undefined;
  title: string;
  subtitle: string;
  actions: ReactNode;
  links: readonly { label: string; href: string }[];
  active: string;
  children: ReactNode;
};
export function Dashboard({
  brand,
  logo,
  title,
  subtitle,
  actions,
  links,
  active,
  children,
}: DashboardProps) {
  const contentId = useId();
  return (
    <div className="culina-dashboard">
      <a className="culina-skip" href={"#" + contentId}>
        Skip to content
      </a>
      <nav aria-label="Business management" className="culina-navigation">
        <strong>
          {logo && <img className="culina-logo" src={logo} alt="" width={40} height={40} />}
          {brand}
        </strong>
        {links.map(({ href, label }) => (
          <a key={href} href={href} aria-current={active === href ? "page" : undefined}>
            {label}
          </a>
        ))}
      </nav>
      <main className="admin-content" id={contentId} tabIndex={-1}>
        <header className="admin-top">
          <div>
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>
          {actions}
        </header>
        {children}
      </main>
    </div>
  );
}
export function Metrics({
  items,
}: {
  items: readonly { label: string; value: number | string }[];
}) {
  return (
    <dl className="culina-metrics">
      {items.map(({ label, value }) => (
        <div className="admin-card" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Render only safe, user-facing explanations and optional recovery actions. */
export function DashboardState({
  kind,
  children,
  action,
}: {
  kind: "loading" | "empty" | "error";
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="culina-state" data-state={kind}>
      <p role={kind === "error" ? "alert" : "status"}>{children}</p>
      {kind !== "loading" && action}
    </div>
  );
}
