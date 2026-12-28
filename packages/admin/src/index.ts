import {
  resolvePrincipal,
  type Principal,
  permits,
  type Area,
  type Role,
  type Operation,
} from "@sabersams/culina-auth";
import {
  isExtension,
  isModule,
  moduleActivation,
  moduleIds,
  moduleRegistry,
  type DashboardExtension,
  type DashboardModule,
} from "./registry.js";
export type { DashboardExtension, DashboardModule } from "./registry.js";
export type Feature = Exclude<Area, "overview">;
export type Destination = { label: string; href: string; area: Area };
export type Settings = {
  name: string;
  accent: string;
  sidebar: string;
  roles: readonly Role[];
  features: readonly string[];
  navigation: readonly Destination[];
};
export function configureAdmin(settings: Settings) {
  const { name, accent, sidebar } = settings;
  if (!name.trim() || ![accent, sidebar].every((c) => /^#[0-9a-f]{6}$/i.test(c)))
    throw Error("Invalid admin brand");
  const roles = new Set(settings.roles);
  const enabled = new Set(settings.features);
  if (
    enabled.size !== settings.features.length ||
    settings.features.some((id) => !isModule(id) || moduleRegistry[id].navigation !== "feature")
  )
    throw Error("Invalid or duplicate admin feature");
  const seen = new Set<string>();
  const items = settings.navigation.map((item) => {
    if (
      !item.label.trim() ||
      !/^\/(?!\/)[^\\\s]*$/.test(item.href) ||
      seen.has(item.href) ||
      !permits("owner", item.area, "read")
    )
      throw Error("Invalid admin destination");
    seen.add(item.href);
    return Object.freeze({ ...item });
  });
  function allows(role: Role, area: Area, operation: Operation = "read") {
    return (
      roles.has(role) &&
      (area === "overview" || enabled.has(area)) &&
      permits(role, area, operation)
    );
  }
  return Object.freeze({
    name,
    accent,
    sidebar,
    allows,
    navigation: (role: Role) => items.filter(({ area }) => allows(role, area)),
  });
}

/** Re-read the signed-in owner for every route/action. Never authorize from submitted fields. */
export async function ownerAccess(
  provider: unknown,
  subject: unknown,
  area: Area,
  operation: Operation,
  config: ReturnType<typeof configureAdmin>,
  lookup: (subject: string) => Promise<{ actorId: string; role: Role } | null>,
) {
  if (provider !== "github" || typeof subject !== "string" || !/^[1-9]\d*$/.test(subject))
    return { status: "denied" } as const;
  try {
    const owner = await lookup(subject);
    if (!owner || owner.role !== "owner" || owner.actorId !== subject)
      return { status: "denied" } as const;
    if (!config.allows(owner.role, area, operation)) return { status: "disabled" } as const;
    return { status: "ok", actor: owner.actorId, githubId: owner.actorId, config } as const;
  } catch {
    return { status: "unavailable" } as const;
  }
}

/** Single-value fields only. Reject uploaded files and duplicate scalar inputs. */
export function scalar(form: { getAll(name: string): unknown[] }, name: string) {
  const entries = form.getAll(name);
  return entries.length === 1 && typeof entries[0] === "string" ? entries[0].trim() : "";
}

/** Only domain errors selected by the caller can cross a server-action boundary. */
export function actionMessage(
  error: unknown,
  known: readonly (abstract new (...args: never[]) => Error)[],
  fallback: string,
) {
  return error instanceof Error && known.some((Type) => error instanceof Type)
    ? error.message
    : fallback;
}

/** Next.js adapter. Call after commit, outside error handling and before redirect. */
export function invalidateViews(
  revalidate: (path: string, type?: "layout") => void,
  publicChanged = false,
) {
  revalidate("/admin", "layout");
  if (publicChanged) revalidate("/");
}

/** Allowlisted, non-secret preferences. They do not grant any authority. */
export type DashboardPresentation = Readonly<{
  logo?: string;
  locale: string;
  timeZone: string;
  preferredUnits: "metric" | "us-customary";
  print: Readonly<{ cardSize: "3x5" | "4x6" }>;
}>;
export type DashboardPresentationInput = Partial<Omit<DashboardPresentation, "print">> & {
  print?: Partial<DashboardPresentation["print"]>;
};

/** Normalize only known presentation fields. Reject unsafe URLs and never echo input in errors. */
export function configurePresentation(input: unknown = {}): DashboardPresentation {
  checkPresentationKeys(input, ["logo", "locale", "timeZone", "preferredUnits", "print"]);
  const {
    logo,
    locale = "en-US",
    timeZone = "America/Los_Angeles",
    preferredUnits = "metric",
    print = {},
  } = input as Record<string, unknown>;
  if (
    logo !== undefined &&
    (typeof logo !== "string" ||
      logo.length > 240 ||
      !/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:png|jpe?g|webp|svg)$/i.test(logo))
  )
    throw Error("Logo must be a same-origin static image path");
  if (typeof locale !== "string" || locale.length > 40 || !/^[A-Za-z0-9-]+$/.test(locale))
    throw Error("Invalid dashboard locale");
  let canonicalLocale: string;
  try {
    canonicalLocale = Intl.getCanonicalLocales(locale)[0]!;
    if (!Intl.NumberFormat.supportedLocalesOf([canonicalLocale]).length) throw Error();
  } catch {
    throw Error("Invalid or unsupported dashboard locale");
  }
  if (
    typeof timeZone !== "string" ||
    timeZone.length > 80 ||
    !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(timeZone)
  )
    throw Error("Invalid dashboard time zone");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
  } catch {
    throw Error("Invalid dashboard time zone");
  }
  if (preferredUnits !== "metric" && preferredUnits !== "us-customary")
    throw Error("Preferred units must be metric or us-customary");
  checkPresentationKeys(print, ["cardSize"]);
  const { cardSize = "3x5" } = print as Record<string, unknown>;
  if (cardSize !== "3x5" && cardSize !== "4x6") throw Error("Recipe card size must be 3x5 or 4x6");
  return Object.freeze({
    ...(logo === undefined ? {} : { logo }),
    locale: canonicalLocale,
    timeZone,
    preferredUnits,
    print: Object.freeze({ cardSize }),
  });
}

/** Server-owned configuration. Only the built-in subset goes to configureAdmin. */
export type DashboardConfig = Readonly<{
  admin: Omit<Settings, "features"> & { features: readonly Feature[] };
  presentation?: DashboardPresentation;
  extensions?: Readonly<Partial<Record<DashboardExtension, { label: string; href: string }>>>;
}>;

/** Resolve registered internal destinations and invalidate affected views after commit. */
export interface DashboardRoutes {
  href: (module: DashboardModule, resourceId?: string) => string;
  invalidate: (modules: readonly DashboardModule[], publicChanged: boolean) => Promise<void>;
}

/** Host binds account lookup and domain services to one installation per request. */
export interface DashboardHost<RequestContext, Services> {
  routes: DashboardRoutes;
  verifiedIdentity: (
    request: RequestContext,
  ) => Promise<import("@sabersams/culina-auth").Identity | null>;
  withInstallation: <T>(
    request: RequestContext,
    work: (scope: {
      config: DashboardConfig;
      lookup: import("@sabersams/culina-auth").Lookup;
      authorizeExtension: (
        principal: import("@sabersams/culina-auth").Principal,
        module: DashboardExtension,
        operation: Operation,
      ) => Promise<boolean>;
      services: Services;
    }) => Promise<T>,
  ) => Promise<T>;
}

const extensions = moduleIds.filter(isExtension);
function checkKeys(value: object, keys: readonly string[]) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw Error("Invalid dashboard configuration");
}

function checkPresentationKeys(value: unknown, keys: readonly string[]) {
  checkKeys(value as object, keys);
  if (![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw Error("Invalid presentation settings");
}

type Link = { module: DashboardModule; label: string; href: string };
type Adapters = Partial<Record<DashboardModule, object>>;

/** Validate a complete installation before dispatch. Only canonical internal paths are accepted. */
export function configureDashboard(
  config: DashboardConfig,
  routes: DashboardRoutes,
  services: Adapters,
) {
  checkKeys(config, ["admin", "extensions", "presentation"]);
  const { admin, extensions: extra = {} } = config;
  const presentation =
    config.presentation === undefined ? undefined : configurePresentation(config.presentation);
  checkKeys(admin, ["name", "accent", "sidebar", "roles", "features", "navigation"]);
  checkKeys(extra, extensions);
  if (
    ![admin.name, admin.accent, admin.sidebar].every((value) => typeof value === "string") ||
    ![admin.navigation, admin.roles, admin.features].every(Array.isArray) ||
    !admin.roles.length ||
    new Set(admin.roles).size !== admin.roles.length ||
    admin.roles.some((role) => !permits(role, "overview", "read")) ||
    typeof routes.href !== "function" ||
    typeof routes.invalidate !== "function"
  )
    throw Error("Invalid dashboard roles or routes");
  const policy = configureAdmin(admin);
  const links = new Map<DashboardModule, Link>();
  const paths = new Set<string>();
  function register(module: DashboardModule, { href, label }: Pick<Link, "href" | "label">) {
    if (
      typeof label !== "string" ||
      !label.trim() ||
      typeof href !== "string" ||
      !/^\/(?:[A-Za-z0-9_~-]+(?:\/[A-Za-z0-9_~-]+)*)?$/.test(href) ||
      paths.has(href) ||
      links.has(module)
    )
      throw Error("Invalid dashboard destination");
    paths.add(href);
    links.set(module, { module, label, href });
  }
  for (const item of admin.navigation) {
    checkKeys(item, ["area", "label", "href"]);
    register(item.area, item);
  }
  for (const key of Object.keys(extra) as DashboardExtension[]) {
    const item = extra[key]!;
    checkKeys(item, ["label", "href"]);
    register(key, item);
  }
  const enabled: DashboardModule[] = [
    "overview",
    ...admin.features,
    ...(Object.keys(extra) as DashboardExtension[]),
  ];
  const activation = moduleActivation(enabled);
  for (const key of enabled) {
    const link = links.get(key);
    if (
      !link ||
      routes.href(key) !== link.href ||
      !Object.hasOwn(services, key) ||
      !services[key] ||
      !["object", "function"].includes(typeof services[key])
    )
      throw Error("Missing dashboard adapter or mismatched route: " + key);
  }
  return {
    theme: { accent: policy.accent, sidebar: policy.sidebar },
    presentation,
    brand: policy.name,
    links: [...links.values()].filter((link) => activation.enabled(link.module)),
    allows: policy.allows,
  };
}

/** Invoke a server handler only after a fresh installation-scoped access check. */
export async function withDashboard<
  Request,
  Services extends Adapters,
  Module extends DashboardModule,
  Result,
>(
  host: DashboardHost<Request, Services>,
  request: Request,
  module: Module,
  operation: Operation,
  work: (context: {
    principal: Principal;
    githubActor: string | null;
    canWrite: () => Promise<boolean>;
    service: NonNullable<Services[Module]>;
    theme: { accent: string; sidebar: string };
    presentation: DashboardPresentation | undefined;
    brand: string;
    active: string;
    links: readonly Link[];
  }) => Promise<Result>,
): Promise<Result | null> {
  if (!isModule(module) || (operation !== "read" && operation !== "write")) return null;
  const id = await host.verifiedIdentity(request);
  if (!id) return null;
  return host.withInstallation(request, async (scope) => {
    const principal = await resolvePrincipal(id.provider, id.subject, scope.lookup);
    if (!principal || (id.provider === "github" && id.subject !== principal.actorId)) return null;
    const githubActor = id.provider === "github" ? principal.actorId : null;
    const dashboard = configureDashboard(scope.config, host.routes, scope.services);
    const active = dashboard.links.find((link) => link.module === module);
    if (!active || !dashboard.allows(principal.role, "overview")) return null;
    const allowed = async (key: DashboardModule, op: Operation) => {
      if (op === "write" && !githubActor) return false;
      if (isExtension(key))
        return (
          principal.role === "owner" &&
          (await scope.authorizeExtension(principal, key, op)) === true
        );
      return dashboard.allows(principal.role, key, op);
    };
    if (!(await allowed(module, "read"))) return null;
    let writable: Promise<boolean> | undefined;
    const canWrite = () => (writable ??= allowed(module, "write"));
    if (operation === "write" && !(await canWrite())) return null;
    const links: Link[] = [];
    for (const link of dashboard.links)
      if (link === active || (await allowed(link.module, "read"))) links.push(link);
    return work({
      principal,
      githubActor,
      canWrite,
      service: scope.services[module]!,
      brand: dashboard.brand,
      theme: dashboard.theme,
      presentation: dashboard.presentation,
      active: active.href,
      links,
    });
  });
}
