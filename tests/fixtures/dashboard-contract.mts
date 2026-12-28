import {
  configureAdmin,
  withDashboard,
  type DashboardConfig,
  type DashboardHost,
  type DashboardModule,
} from "@sabersams/culina-admin";

import {
  moduleRegistry,
  modulePath,
  moduleForCommand,
  resolveModuleDependencies,
  type DashboardExtension,
  type ModuleCommand,
} from "@sabersams/culina-admin/registry";

const registered: DashboardModule | undefined = moduleForCommand("receive");
const command: ModuleCommand = moduleRegistry.production.commands[0];
const dependencies = resolveModuleDependencies(Object.entries(moduleRegistry));
const required: readonly DashboardExtension[] = dependencies.production;
// @ts-expect-error Resolved stores cannot be mutated.
dependencies.catalog.push("costing");
modulePath("recipes", "/kitchen");
// @ts-expect-error Planned features cannot provide routes.
modulePath("payroll");
// @ts-expect-error Commands are restricted to implemented operations.
const unknownCommand: ModuleCommand = "clockIn";
// @ts-expect-error A consumer cannot mutate the registry.
moduleRegistry.inventory.commands.push("clockIn");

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
