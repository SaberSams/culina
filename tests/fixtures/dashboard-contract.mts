import {
  configureAdmin,
  withDashboard,
  type DashboardConfig,
  type DashboardHost,
  type DashboardModule,
} from "@sabersams/culina-admin";

const config = {
  admin: {
    name: "Sample",
    accent: "#345678",
    sidebar: "#123456",
    roles: ["owner"],
    features: ["inventory"],
    navigation: [
      { area: "overview", label: "Home", href: "/" },
      { area: "inventory", label: "Stock", href: "/stock" },
    ],
  },
  extensions: { costing: { label: "Costs", href: "/costs" } },
} as const satisfies DashboardConfig;

const policy = configureAdmin(config.admin);
// @ts-expect-error Extensions cannot inherit a built-in permission.
policy.allows("owner", "costing", "read");
// @ts-expect-error Unknown modules cannot be registered.
const unknownModule: DashboardModule = "payroll";
// @ts-expect-error The dashboard narrows the legacy string feature list.
const invalid: DashboardConfig["admin"]["features"] = ["production"];

type RequestContext = { session: string };
type Services = {
  overview: object;
  inventory: object;
  costing: { estimateCents: () => Promise<number> };
};
export function readCost(
  host: DashboardHost<RequestContext, Services>,
  request: RequestContext,
): Promise<number | null> {
  return withDashboard(host, request, "costing", "read", async ({ service }) =>
    service.estimateCents(),
  );
}
