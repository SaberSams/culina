import type { ReactNode } from "react";
import { withDashboard, type DashboardModule } from "@sabersams/culina-admin";
import {
  renderModule,
  type Dispatch,
  type ModuleHost,
  type ModuleServices,
  type ModuleQuery,
} from "@sabersams/culina-ui/modules";
import { DashboardOverview, DashboardPageState, DashboardShell } from "./shell.js";

type AuthorizedLink = Readonly<{ module: DashboardModule; label: string; href: string }>;
export type DashboardPageContext<M extends DashboardModule> = Readonly<{
  module: M;
  links: readonly AuthorizedLink[];
  service: NonNullable<ModuleServices[M]>;
  canWrite: boolean;
  locale?: string | undefined;
}>;
export type DashboardPage = Readonly<{
  content: ReactNode;
  actions?: ReactNode;
  subtitle?: string;
}>;

/**
 * Execute a host read renderer only for an authorized registered module. The
 * callback and scoped service are server-only; return selected view data/markup.
 * The write hint is UI guidance, never permission to perform a mutation.
 */
export async function renderDashboardPage<R, M extends DashboardModule>(
  host: ModuleHost<R>,
  request: R,
  module: M,
  read: (context: DashboardPageContext<M>) => Promise<DashboardPage | null>,
  ownerSettings = false,
) {
  return withDashboard(host, request, module, "read", async (scope) => {
    const title = scope.links.find((link) => link.module === module)!.label;
    let page: DashboardPage;
    let canWrite = false;
    try {
      // Mirror the existing UI module renderer; mutations still reauthorize in submitModule.
      canWrite =
        !!scope.githubActor &&
        (module !== "costing" ||
          ("recordPrice" in scope.service && typeof scope.service.recordPrice === "function")) &&
        (await scope.canWrite());
      page = (await read({
        module,
        links: scope.links,
        service: scope.service,
        canWrite,
        locale: scope.presentation?.locale,
      })) ?? {
        content: <DashboardPageState status="not-found" />,
      };
    } catch {
      // Authorization succeeded, so this page may show its authorized shell,
      // but a failed read must never expose internal error details.
      page = { content: <DashboardPageState status="error" /> };
    }
    return (
      <DashboardShell
        brand={scope.brand}
        presentation={scope.presentation}
        theme={scope.theme}
        title={title}
        subtitle={page.subtitle ?? (canWrite ? "Manage" : "Read only")}
        active={scope.active}
        links={scope.links}
        actions={
          ownerSettings &&
          module === "overview" &&
          scope.githubActor &&
          scope.principal.role === "owner" ? (
            <a href="/admin/settings">Business settings</a>
          ) : (
            page.actions
          )
        }
      >
        {page.content}
      </DashboardShell>
    );
  });
}

/** Fetch a distinct metric group for each currently authorized read destination. */
export function renderDashboardOverview<R>(host: ModuleHost<R>, request: R, ownerSettings = false) {
  return renderDashboardPage(
    host,
    request,
    "overview",
    async ({ service, links, locale }) => {
      const [metrics, modules] = await Promise.all([
        service.metrics("overview"),
        Promise.all(
          links
            .filter(({ module }) => module !== "overview")
            .map(async ({ module, href, label }) => ({
              href,
              label,
              metrics: await service.metrics(module),
            })),
        ),
      ]);
      return { content: <DashboardOverview metrics={metrics} modules={modules} locale={locale} /> };
    },
    ownerSettings,
  );
}

/** Render existing operational workflows in the shared shell without a second
 * authorization check or a second implementation of any domain operation. */
export function renderDashboardModule<R>(
  host: ModuleHost<R>,
  request: R,
  module: DashboardModule,
  dispatch: Dispatch,
  query: ModuleQuery = {},
  ownerSettings = false,
) {
  if (module === "overview") return renderDashboardOverview(host, request, ownerSettings);
  return renderModule(host, request, module, dispatch, query, ({ content, ...frame }) => (
    <DashboardShell {...frame}>{content}</DashboardShell>
  ));
}
