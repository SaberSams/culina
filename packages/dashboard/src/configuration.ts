/** Server-owned installation configuration. Never parse browser flags as settings. */
import {
  configurePresentation,
  configureAdmin,
  type DashboardConfig,
  type DashboardModule,
  type DashboardRoutes,
  type DashboardPresentationInput,
  type Feature,
} from "@sabersams/culina-admin";
import { configureModules, type ModuleServices } from "@sabersams/culina-ui/modules";
import {
  enabledModules,
  isExtension,
  moduleIds,
  modulePath,
  moduleRegistry,
} from "@sabersams/culina-admin/registry";

type Role = DashboardConfig["admin"]["roles"][number];

export type BusinessDashboardSettings = Readonly<{
  name: string;
  enabledModules: readonly DashboardModule[];
  basePath?: string;
  roles?: readonly Role[];
  theme?: Readonly<{ accent?: string; sidebar?: string }>;
  labels?: Readonly<Partial<Record<DashboardModule, string>>>;
}> &
  DashboardPresentationInput;

function record(value: unknown, keys: readonly string[], field: string): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw Error("Invalid " + field + " settings; use only documented fields");
  return value as Record<string, unknown>;
}
function label(value: unknown, field: string) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 100 ||
    [...value].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    throw Error("Invalid " + field);
  return value.trim();
}

/**
 * Validate the declarative settings and existing module adapters before startup.
 * Host constructs the services from its trusted installation, and owns identity,
 * membership lookup, connection selection and post-commit cache invalidation.
 */
export function configureBusinessDashboard(
  settings: unknown,
  services: ModuleServices,
  invalidate: DashboardRoutes["invalidate"],
) {
  const input = record(
    settings,
    [
      "name",
      "enabledModules",
      "basePath",
      "roles",
      "theme",
      "labels",
      "logo",
      "locale",
      "timeZone",
      "preferredUnits",
      "print",
    ],
    "business dashboard",
  );
  const name = label(input.name, "business name");
  const {
    enabledModules: selection,
    basePath = "/admin",
    roles = ["owner"],
    theme = {},
    labels: customLabels = {},
  } = input;
  const modules = enabledModules(selection);
  if (typeof basePath !== "string") throw Error("Invalid base path");
  if (
    !Array.isArray(roles) ||
    !roles.length ||
    new Set(roles).size !== roles.length ||
    roles.some((role) => !["owner", "manager", "employee"].includes(role))
  )
    throw Error("Select unique recognized dashboard roles");
  const { accent = "#146452", sidebar = "#173730" } = record(theme, ["accent", "sidebar"], "theme");
  if (
    typeof accent !== "string" ||
    typeof sidebar !== "string" ||
    ![accent, sidebar].every((value) => /^#[0-9a-f]{6}$/i.test(value))
  )
    throw Error("Theme colors must be six-digit hex values");
  const configuredLabels = record(customLabels, moduleIds, "module label");
  for (const key of Object.keys(configuredLabels)) {
    if (!modules.some((id) => id === key)) throw Error("Cannot label a disabled module");
    label(configuredLabels[key], "module label");
  }
  const presentation = configurePresentation(
    Object.fromEntries(
      ["logo", "locale", "timeZone", "preferredUnits", "print"]
        .filter((key) => Object.hasOwn(input, key))
        .map((key) => [key, input[key]]),
    ),
  );
  const href: DashboardRoutes["href"] = (module) => modulePath(module, basePath);
  if (typeof invalidate !== "function") throw Error("Missing dashboard invalidation adapter");
  const routes: DashboardRoutes = Object.freeze({
    href,
    invalidate: (affected: readonly DashboardModule[], publicChanged: boolean) =>
      invalidate(
        affected.filter((module) => modules.includes(module)),
        publicChanged,
      ),
  });
  const destination = (module: DashboardModule) =>
    Object.freeze({
      label: label(configuredLabels[module] ?? moduleRegistry[module].label, "module label"),
      href: href(module),
    });
  const features = modules.filter((m): m is Feature => moduleRegistry[m].navigation === "feature");
  const config: DashboardConfig = Object.freeze({
    admin: Object.freeze({
      name,
      accent,
      sidebar,
      roles: Object.freeze([...roles] as Role[]),
      features: Object.freeze(features),
      navigation: Object.freeze(
        ["overview" as const, ...features].map((area) =>
          Object.freeze({ area, ...destination(area) }),
        ),
      ),
    }),
    extensions: Object.freeze(
      Object.fromEntries(
        modules.filter(isExtension).map((module) => [module, destination(module)]),
      ),
    ),
    presentation,
  });
  const policy = configureAdmin(config.admin);
  if (
    features.some(
      (module) => !config.admin.roles.some((role) => policy.allows(role, module, "read")),
    ) ||
    (Object.keys(config.extensions ?? {}).length && !config.admin.roles.includes("owner"))
  )
    throw Error("Enabled module has no eligible configured role");
  const registered = Object.freeze(configureModules(config, routes, services));
  return Object.freeze({ config, routes, modules: registered });
}
