import {
  Dashboard,
  DashboardShell,
  type DashboardShellProps,
  type DashboardModule,
  type Dispatch,
} from "@sabersams/culina-dashboard";
import {
  configureModules,
  configureBusinessDashboard,
  createNextDashboardHost,
  type BusinessDashboardSettings,
  renderDashboardPage,
  renderDashboardModule,
  type ModuleQuery,
  renderDashboardOverview,
  submitModule,
  type DashboardConfig,
  type DashboardRoutes,
  type ModuleHost,
  type ModuleServices,
} from "@sabersams/culina-dashboard/server";

const config = {
  admin: {
    name: "Fictional Pantry",
    accent: "#345678",
    sidebar: "#123456",
    roles: ["owner"],
    features: [],
    navigation: [{ area: "overview", label: "Overview", href: "/manage" }],
  },
} as const satisfies DashboardConfig;

const routes: DashboardRoutes = {
  href: (module) => (module === "overview" ? "/manage" : "/manage/" + module),
  invalidate: async () => {},
};
const services: ModuleServices = { overview: { metrics: async () => [] } };
configureModules(config, routes, services);
type RequestContext = { readonly session: string };

// The application constructs this request context on the server. This is a
// compile-time fixture only; it is not a production session implementation.
export const host: ModuleHost<RequestContext> = {
  routes,
  verifiedIdentity: async () => null,
  withInstallation: async (_request, work) =>
    work({ config, services, lookup: async () => null, authorizeExtension: async () => false }),
};
export function screen(request: RequestContext) {
  const dispatch: Dispatch = (command, payload) => submitModule(host, request, command, payload);
  const query: ModuleQuery = { view: "stock" };
  return renderDashboardModule(host, request, "inventory", dispatch, query);
}
export const shell = Dashboard;

// @ts-expect-error Employee scheduling is not an existing module.
export const unknown: DashboardModule = "employee-scheduling";
// @ts-expect-error Commands cannot accept a caller-supplied actor as a separate argument.
submitModule(host, { session: "synthetic" }, "movement", new FormData(), "42");
// @ts-expect-error The root is presentation-only; import renderModule from /server.
export { renderModule as unsafe } from "@sabersams/culina-dashboard";
// @ts-expect-error Installation-scoped services are required alongside the verified identity.
export const missingScope: ModuleHost<RequestContext> = {
  routes,
  verifiedIdentity: async () => null,
};

export const presentationalShell = DashboardShell;
export const overview = (request: RequestContext) => renderDashboardOverview(host, request);
export const hostPage = (request: RequestContext) =>
  renderDashboardPage(host, request, "overview", async ({ service, links, canWrite }) => {
    const metrics = await service.metrics("overview");
    const active: DashboardShellProps["links"] = links;
    return { content: metrics.length + active.length, subtitle: canWrite ? "Manage" : "Read only" };
  });
// @ts-expect-error Unknown module keys must not reach the scoped callback.
renderDashboardPage(host, { session: "synthetic" }, "payroll", async () => null);
// @ts-expect-error The new page loader is server-only.
export { renderDashboardPage as unsafePage } from "@sabersams/culina-dashboard";

// @ts-expect-error Operational rendering is server-only.
export { renderDashboardModule as unsafeModule } from "@sabersams/culina-dashboard";

const settings = {
  name: "Fictional Bakery",
  enabledModules: ["overview"],
  basePath: "/management",
  logo: "/assets/logo.svg",
  theme: { accent: "#146452" },
  locale: "en-US",
  timeZone: "America/New_York",
  preferredUnits: "metric",
  print: { cardSize: "4x6" },
} as const satisfies BusinessDashboardSettings;
export const configured = configureBusinessDashboard(settings, services, routes.invalidate);
// @ts-expect-error Startup configuration is server-only.
export { configureBusinessDashboard as unsafeConfiguration } from "@sabersams/culina-dashboard";

export const nextHost = createNextDashboardHost({
  settings,
  services,
  lookup: async () => null,
  authorizeExtension: async () => false,
  verifySession: async () => null,
  requestOrigin: async () => null,
  origin: "https://kitchen.example.invalid",
  revalidatePath: () => {},
});
export const nextAction: Dispatch = nextHost.action;
// @ts-expect-error Host adapter may only be imported from the server entry.
export { createNextDashboardHost as unsafeNextHost } from "@sabersams/culina-dashboard";
