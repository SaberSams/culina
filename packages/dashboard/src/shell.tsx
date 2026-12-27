import type { ReactNode } from "react";
import { useId } from "react";
import type { DashboardPresentation } from "@sabersams/culina-admin";
import { AdminTheme, Dashboard, DashboardState, Metrics } from "@sabersams/culina-ui";

export type DashboardLink = Readonly<{ label: string; href: string }>;
export type DashboardMetric = Readonly<{ label: string; value: string | number }>;
export type DashboardShellProps = Readonly<{
  brand: string;
  presentation?: DashboardPresentation | undefined;
  theme: { accent: string; sidebar: string };
  title: string;
  subtitle: string;
  active: string;
  links: readonly DashboardLink[];
  actions?: ReactNode;
  children: ReactNode;
}>;

/** Presentation only: the host must supply authorized destinations and safe view data. */
export function DashboardShell({
  brand,
  presentation,
  theme,
  title,
  subtitle,
  active,
  links,
  actions,
  children,
}: DashboardShellProps) {
  return (
    <div className="culina-shell">
      <AdminTheme theme={theme}>
        <Dashboard
          brand={brand}
          logo={presentation?.logo}
          title={title}
          subtitle={subtitle}
          active={active}
          links={links}
          actions={actions}
        >
          <div className="culina-shell-content">{children}</div>
        </Dashboard>
      </AdminTheme>
    </div>
  );
}

export type DashboardPageStatus = "loading" | "empty" | "error" | "not-found";
const messages: Record<DashboardPageStatus, string> = {
  loading: "Loading this page…",
  empty: "There are no records to display yet.",
  error: "Unable to load this page. Refresh to try again.",
  "not-found": "This page or record is unavailable.",
};

/** Share accessible feedback without exposing raw errors or creating inert controls. */
export function DashboardPageState({
  status,
  message,
  action,
}: {
  status: DashboardPageStatus;
  message?: string;
  action?: ReactNode;
}) {
  return (
    <div className="culina-page-state" data-page-state={status}>
      <DashboardState kind={status === "not-found" ? "empty" : status} action={action}>
        {message ?? messages[status]}
      </DashboardState>
    </div>
  );
}

/** A named section for host-provided content; retain one page-level h1. */
export function DashboardPanel({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="culina-shell-panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

export type DashboardOverviewModule = DashboardLink & {
  metrics: readonly DashboardMetric[];
};

/** Render summary metrics and only the module cards supplied by the authorized host. */
export function DashboardOverview({
  metrics,
  modules,
  locale,
}: {
  locale?: string | undefined;
  metrics: readonly DashboardMetric[];
  modules: readonly DashboardOverviewModule[];
}) {
  const format = (items: readonly DashboardMetric[]) =>
    locale
      ? items.map((item) => ({
          ...item,
          value:
            typeof item.value === "number"
              ? new Intl.NumberFormat(locale, { maximumFractionDigits: 20 }).format(item.value)
              : item.value,
        }))
      : items;
  return (
    <div className="culina-shell-overview">
      <DashboardPanel title="Summary">
        {metrics.length ? (
          <Metrics items={format(metrics)} />
        ) : (
          <DashboardPageState status="empty" message="No summary metrics available yet." />
        )}
      </DashboardPanel>
      {modules.length > 0 && (
        <DashboardPanel title="Management modules">
          <div className="culina-shell-module-grid">
            {modules.map(({ href, label, metrics }) => (
              <article className="culina-shell-module-card" key={href}>
                <h3>
                  <a href={href}>{label}</a>
                </h3>
                {metrics.length ? (
                  <Metrics items={format(metrics)} />
                ) : (
                  <p className="culina-shell-muted">No metrics available yet.</p>
                )}
              </article>
            ))}
          </div>
        </DashboardPanel>
      )}
    </div>
  );
}
