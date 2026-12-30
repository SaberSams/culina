/** App Router host boundary; no framework runtime dependency and no session
 * implementation. Configure one instance per trusted installation/deployment. */
import { validDay } from "@sabersams/culina-costing";
import { withDashboard } from "@sabersams/culina-admin";
import { isModule } from "@sabersams/culina-admin/registry";
import {
  recipePhoto,
  submitModule,
  type Dispatch,
  type ModuleHost,
  type ModuleQuery,
  type ModuleServices,
} from "@sabersams/culina-ui/modules";
import { configureBusinessDashboard } from "./configuration.js";
import { renderDashboardModule } from "./pages.js";

type Host = ModuleHost<void>;
type Scope = Parameters<Parameters<Host["withInstallation"]>[1]>[0];

export type NextDashboardHostOptions = Readonly<{
  settings: unknown;
  services: ModuleServices;
  lookup: Scope["lookup"];
  authorizeExtension: Scope["authorizeExtension"];
  /** Must verify a fresh provider session, including expiry and revocation. */
  verifySession: () => ReturnType<Host["verifiedIdentity"]>;
  /** Read the Origin header of the current server action, not an action argument. */
  requestOrigin: () => Promise<string | null>;
  /** Canonical trusted deployment origin, never derived from Host/forwarded headers. */
  origin: string;
  /** Bind Next revalidatePath to this installation only. */
  revalidatePath: (path: string) => void | Promise<void>;
  /** Optional revalidation of this installation's public projections. */
  /** Expose the standard settings destination on owner overviews only. */
  ownerSettings?: boolean;
  publicPaths?: readonly string[];
}>;

const failure = () => ({
  ok: false,
  message: "Unable to confirm this change. Refresh and check access, inputs and current records.",
});

function canonicalOrigin(value: string) {
  const url = new URL(value);
  if (
    url.origin !== value ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
  )
    throw Error("Use a canonical HTTPS deployment origin (HTTP only on loopback)");
  return url.origin;
}

function privateResponse(status: number, bytes?: Uint8Array) {
  return new Response(bytes ? Uint8Array.from(bytes).buffer : null, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      ...(bytes ? { "Content-Type": "image/jpeg" } : {}),
    },
  });
}

const hasControl = (value: string) =>
  [...value].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);

/** Only recognized scalar query keys may cross the server route boundary. */
function queryValues(module: string, input: unknown): ModuleQuery | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(input))
  )
    return null;
  const result: Record<string, string> = {};
  const views =
    module === "inventory"
      ? ["stock", "barcodes", "ingredients", "counts"]
      : module === "purchasing"
        ? ["orders", "suppliers"]
        : [];
  const fields = module === "costing" ? ["id", "day", "runs"] : views.length ? ["id", "view"] : [];
  for (const key of Reflect.ownKeys(input)) {
    const value = Object.getOwnPropertyDescriptor(input, key)?.value;
    if (
      typeof key !== "string" ||
      !fields.includes(key) ||
      (key === "view" && !views.includes(value)) ||
      typeof value !== "string" ||
      (key === "day" && !validDay(value)) ||
      (key === "runs" && !/^[1-9]\d{0,5}$/.test(value)) ||
      !value.trim() ||
      value.length > 255 ||
      hasControl(value)
    )
      return null;
    result[key] = value;
  }
  if (
    result.id &&
    ((module === "inventory" && result.view !== "counts") ||
      (module === "purchasing" && result.view === "suppliers"))
  )
    return null;
  return result;
}

/**
 * Wrap existing guards for a single fixed installation. Create this only from
 * trusted server configuration, never from route params or cookies. Each method
 * resolves the current session and scoped active account independently.
 */
export function createNextDashboardHost(options: NextDashboardHostOptions) {
  const { services, lookup, authorizeExtension, verifySession, requestOrigin, revalidatePath } =
    options;
  if (
    [lookup, authorizeExtension, verifySession, requestOrigin, revalidatePath].some(
      (fn) => typeof fn !== "function",
    )
  )
    throw Error("Missing dashboard host adapter");
  const origin = canonicalOrigin(options.origin);
  const publicPaths = [...new Set(options.publicPaths ?? [])];
  if (
    publicPaths.some(
      (path) =>
        typeof path !== "string" ||
        path.length > 200 ||
        !/^\/(?:[A-Za-z0-9_~-]+(?:\/[A-Za-z0-9_~-]+)*)?$/.test(path),
    )
  )
    throw Error("Public revalidation paths must be canonical internal paths");

  const { config, routes, modules } = configureBusinessDashboard(
    options.settings,
    services,
    async (affected, publicChanged) => {
      for (const module of affected) await revalidatePath(routes.href(module));
      if (publicChanged) for (const path of publicPaths) await revalidatePath(path);
    },
  );
  const scope = Object.freeze({ config, services, lookup, authorizeExtension });
  const host: Host = {
    routes,
    verifiedIdentity: () => verifySession(),
    withInstallation: async (_request, work) => work(scope),
  };

  const action: Dispatch = async (command, input) => {
    try {
      // Next also checks Origin/Host. Require our configured origin even when
      // Next allows a missing Origin, and never trust a forwarded host.
      if ((await requestOrigin()) !== origin) return failure();
      if (!input || typeof input !== "object") return failure();
      return await submitModule(host, undefined, command, input);
    } catch {
      return failure();
    }
  };

  return Object.freeze({
    overviewPath: routes.href("overview"),
    async canEnter() {
      return (await withDashboard(host, undefined, "overview", "read", async () => true)) === true;
    },
    /** Passed dispatch must be a real host-defined "use server" action. */
    async page(module: unknown, query: unknown, dispatch: Dispatch) {
      if (!isModule(module) || !modules.includes(module)) return null;
      const parsed = queryValues(module, query);
      if (!parsed) return null;
      try {
        return await renderDashboardModule(
          host,
          undefined,
          module,
          dispatch,
          parsed,
          options.ownerSettings,
        );
      } catch {
        // No raw provider, DB, or configuration error crosses the boundary.
        throw Error("Dashboard temporarily unavailable");
      }
    },
    action,
    /** Mount GET at the configured recipes path + /photo; pass the full search parameters. */
    async photo(input: unknown) {
      if (!modules.includes("recipes")) return privateResponse(404);
      const ids =
        input instanceof URLSearchParams
          ? input.size === 1 || (input.size === 2 && /^[1-9]\d{0,9}$/.test(input.get("v") ?? ""))
            ? input.getAll("id")
            : []
          : input;
      if (
        !Array.isArray(ids) ||
        ids.length !== 1 ||
        typeof ids[0] !== "string" ||
        !ids[0].trim() ||
        ids[0].length > 255 ||
        hasControl(ids[0])
      )
        return privateResponse(404);
      try {
        const bytes = await recipePhoto(host, undefined, ids[0]);
        return bytes ? privateResponse(200, bytes) : privateResponse(404);
      } catch {
        return privateResponse(503);
      }
    },
  });
}
