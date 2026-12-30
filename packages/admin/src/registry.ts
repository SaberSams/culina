/** Static descriptors only. Adapter checks, access decisions and installers run at their own boundaries. */
import type { Area } from "@sabersams/culina-auth";

export type DashboardExtension = "costing" | "production" | "catalog";
export type DashboardModule = Area | DashboardExtension;

const core = {
  permission: "area",
  navigation: "feature",
  storage: "core",
  dependencies: [],
  initialize: "initialize",
} as const;
const extension = {
  permission: "owner",
  navigation: "extension",
  dependencies: [],
  initialize: "initializeModules",
} as const;

// The key is also the service and route segment. Preserve the original default navigation order.
const definitions = {
  overview: {
    ...core,
    navigation: "overview",
    label: "Overview",
    configuration: "none",
    commands: [],
  },
  inventory: {
    ...core,
    label: "Inventory",
    configuration: "stock",
    commands: [
      "ingredient",
      "movement",
      "unit",
      "barcode",
      "barcodeStatus",
      "start",
      "scan",
      "undo",
      "loose",
      "finish",
    ],
  },
  purchasing: {
    ...core,
    label: "Purchasing",
    configuration: "stock",
    commands: [
      "supplier",
      "supplierStatus",
      "link",
      "prefer",
      "order",
      "transition",
      "adjust",
      "receive",
    ],
  },
  recipes: {
    ...core,
    label: "Recipes",
    configuration: "categories",
    commands: ["recipe"],
  },
  costing: {
    ...extension,
    label: "Costing",
    configuration: "none",
    storage: "costing",
    commands: ["price"],
  },
  production: {
    ...extension,
    label: "Production",
    configuration: "none",
    storage: "production",
    // These are backing stores. They confer no screen or command permissions.
    dependencies: ["catalog", "costing"],
    commands: ["batch"],
  },
  catalog: {
    ...extension,
    label: "Catalog",
    configuration: "listings",
    storage: "catalog",
    commands: ["draft", "publish", "withdraw"],
  },
} as const satisfies {
  [K in DashboardModule]: {
    label: string;
    navigation: K extends DashboardExtension
      ? "extension"
      : K extends "overview"
        ? "overview"
        : "feature";
    permission: K extends Area ? "area" : "owner";
    configuration: "none" | "stock" | "categories" | "listings";
    storage: K extends Area ? "core" : K;
    dependencies: readonly DashboardExtension[];
    initialize: K extends Area ? "initialize" : "initializeModules";
    commands: readonly string[];
  };
};

export type ModuleCommand = (typeof definitions)[DashboardModule]["commands"][number];
export const moduleIds = Object.freeze(Object.keys(definitions) as DashboardModule[]);
const commands = new Map<string, DashboardModule>();
for (const id of moduleIds) {
  const descriptor = definitions[id];
  for (const command of descriptor.commands) {
    if (commands.has(command)) throw Error("Duplicate module command");
    commands.set(command, id);
  }
  Object.freeze(descriptor.commands);
  Object.freeze(descriptor.dependencies);
  Object.freeze(descriptor);
}
export const moduleRegistry = Object.freeze(definitions);

export function isModule(id: unknown): id is DashboardModule {
  return typeof id === "string" && Object.hasOwn(moduleRegistry, id);
}

export function isExtension(id: unknown): id is DashboardExtension {
  return isModule(id) && moduleRegistry[id].permission === "owner";
}

export function moduleForCommand(command: unknown) {
  return typeof command === "string" ? commands.get(command) : undefined;
}

/** Read only own array elements. Never execute getters on portable settings. */
export function enabledModules(input: unknown): readonly DashboardModule[] {
  if (
    !Array.isArray(input) ||
    input.length > moduleIds.length ||
    Reflect.ownKeys(input).length !== input.length + 1
  )
    throw Error("Invalid module selection");
  const selected: DashboardModule[] = [];
  for (let index = 0; index < input.length; index++) {
    const item = Object.getOwnPropertyDescriptor(input, index);
    if (
      !item?.enumerable ||
      !("value" in item) ||
      !isModule(item.value) ||
      selected.includes(item.value)
    )
      throw Error("Unknown or duplicate module");
    selected.push(item.value);
  }
  if (!selected.includes("overview")) throw Error("Missing overview module");
  return Object.freeze(selected);
}

/** Validate one server selection for both dashboard and public requests. */
export function moduleActivation(input: unknown) {
  const screens = enabledModules(input);
  const enabled = (key: unknown) => isModule(key) && screens.includes(key);
  return Object.freeze({ enabled, publicCatalog: enabled("catalog") });
}

/** Base paths are installation settings. The persistent host mounts at /admin. */
export function modulePath(id: DashboardModule, basePath = "/admin") {
  if (!isModule(id)) throw Error("Unknown dashboard module");
  if (
    typeof basePath !== "string" ||
    basePath.length > 160 ||
    !/^\/(?:[A-Za-z0-9_~-]+(?:\/[A-Za-z0-9_~-]+)*)?$/.test(basePath)
  )
    throw Error("Base path must be a canonical internal path");
  return (basePath === "/" ? "" : basePath) + "/" + id;
}

type StorageDescriptor = Readonly<{
  storage: "core" | DashboardExtension;
  initialize: "initialize" | "initializeModules";
  dependencies: readonly DashboardExtension[];
}>;

/** Validate a complete set of descriptors without registering or activating anything. */
export function resolveModuleDependencies(
  entries: readonly (readonly [string, StorageDescriptor])[],
) {
  const descriptors = new Map(entries);
  if (descriptors.size !== entries.length || entries.some(([id]) => !isModule(id)))
    throw Error("Unknown or duplicate module descriptor");

  const visiting = new Set<DashboardModule>();
  const resolved = new Map<DashboardModule, readonly DashboardExtension[]>();
  function visit(id: DashboardModule): readonly DashboardExtension[] {
    const cached = resolved.get(id);
    if (cached) return cached;
    if (visiting.has(id)) throw Error("Cyclic module dependency");
    const descriptor = descriptors.get(id);
    if (!descriptor) throw Error("Missing module descriptor");
    const { storage, initialize, dependencies } = descriptor;
    const extension = isExtension(id);
    if (
      storage !== (extension ? id : "core") ||
      initialize !== (extension ? "initializeModules" : "initialize")
    )
      throw Error("Incompatible module storage");
    if (!Array.isArray(dependencies) || new Set(dependencies).size !== dependencies.length)
      throw Error("Missing or duplicate module dependencies");

    visiting.add(id);
    const stores = new Set<DashboardExtension>();
    for (const dependency of dependencies) {
      if (!isExtension(dependency)) throw Error("Unknown storage dependency");
      for (const store of visit(dependency)) stores.add(store);
    }
    if (storage !== "core") stores.add(storage);
    visiting.delete(id);
    const ordered = Object.freeze([...stores]);
    resolved.set(id, ordered);
    return ordered;
  }

  // Check disabled branches too. Only the selected closures are used for an installation.
  for (const id of moduleIds) {
    const stores = visit(id);
    // A different path may satisfy a registered prerequisite, but it cannot omit one.
    if (moduleRegistry[id].dependencies.some((store) => !stores.includes(store)))
      throw Error("Missing required storage dependency");
  }
  return Object.freeze(Object.fromEntries(resolved)) as Readonly<
    Record<DashboardModule, readonly DashboardExtension[]>
  >;
}

const storesByModule = resolveModuleDependencies(Object.entries(moduleRegistry));

/** Project backing stores in dependency order without activating their screens. */
export function moduleStores(selection: readonly DashboardModule[]) {
  const stores = enabledModules(selection).flatMap((id) => storesByModule[id]);
  return Object.freeze([...new Set(stores)]);
}
