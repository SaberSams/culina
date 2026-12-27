import { randomUUID } from "node:crypto";
import { withDashboard, type DashboardHost, type DashboardModule } from "@sabersams/culina-admin";
import type { createKitchen, Card, Change } from "@sabersams/culina-kitchen";
import { orderId } from "@sabersams/culina-kitchen/purchase-order-validation";
import {
  InputError,
  market,
  product,
  review,
  evidence,
  type listingStore,
} from "@sabersams/culina-catalog/listings";
import type { production } from "@sabersams/culina-costing/production";
import type { Quote } from "@sabersams/culina-costing";
import type { Market, Choice } from "./production-types.js";

type Kitchen = ReturnType<typeof createKitchen>;
export type ModuleServices = {
  overview: {
    metrics: (
      module: DashboardModule,
    ) => Promise<readonly { label: string; value: string | number }[]>;
  };
  inventory?: { kitchen: Kitchen; stockName: string };
  purchasing?: { kitchen: Kitchen; stockName: string };
  recipes?: { kitchen: Kitchen; categories: readonly string[] };
  costing?: {
    kitchen: Kitchen;
    quotes: () => Promise<Quote[]>;
    recordPrice?: (actor: string, form: FormData) => Promise<void>;
  };
  production?: {
    store: ReturnType<typeof production>;
    options: () => Promise<{ markets: Market[]; choices: Choice[] }>;
  };
  catalog?: {
    store: ReturnType<typeof listingStore>;
    kitchen: Kitchen;
    sizes: Record<number, string>;
    prefix: string;
  };
};
export type ModuleHost<R> = DashboardHost<R, ModuleServices>;
export type ListingRow = { id: string; revision: number; visible: boolean } & (
  | { kind: "market"; draft: ReturnType<typeof market> }
  | { kind: "product"; draft: ReturnType<typeof product> }
);
const operations = {
  ingredient: "inventory",
  movement: "inventory",
  unit: "inventory",
  barcode: "inventory",
  barcodeStatus: "inventory",
  start: "inventory",
  scan: "inventory",
  undo: "inventory",
  loose: "inventory",
  finish: "inventory",
  supplier: "purchasing",
  supplierStatus: "purchasing",
  link: "purchasing",
  prefer: "purchasing",
  order: "purchasing",
  transition: "purchasing",
  adjust: "purchasing",
  receive: "purchasing",
  recipe: "recipes",
  price: "costing",
  batch: "production",
  draft: "catalog",
  publish: "catalog",
  withdraw: "catalog",
} as const;
export type Command = keyof typeof operations;
export type ActionResult = { ok: boolean; message: string; id?: string; card?: Card };
export type Dispatch = (command: Command, input: FormData | Change) => Promise<ActionResult>;

function field(form: FormData, key: string, optional = false, limit = 1000) {
  const values = form.getAll(key);
  if (!values.length && optional) return "";
  const value = values[0];
  if (
    values.length !== 1 ||
    typeof value !== "string" ||
    (!optional && !value.trim()) ||
    value.length > limit
  )
    throw Error("Invalid field");
  return value.trim();
}
function lines(form: FormData, ...keys: string[]) {
  const columns = keys.map((key) => form.getAll(key));
  const count = columns[0]!.length;
  if (count > 40 || columns.some((c) => c.length !== count || c.some((v) => typeof v !== "string")))
    throw Error("Invalid lines");
  return Array.from(
    { length: count },
    (_, i) => (key: string) => (columns[keys.indexOf(key)]![i] as string).trim(),
  );
}
function changed(rows: unknown[]) {
  if (!rows.length) throw Error("No change");
}
async function kitchenAction(
  k: Kitchen,
  actor: string,
  command: Command,
  form: FormData,
): Promise<Partial<ActionResult>> {
  const get = (key: string, optional = false, limit = 1000) => field(form, key, optional, limit);
  const status = () => {
    const value = get("active");
    if (value !== "true" && value !== "false") throw Error("Invalid status");
    return value === "true";
  };
  switch (command) {
    case "ingredient":
      return { id: await k.saveIngredient(form, actor) };
    case "movement":
      await k.recordMovement({
        actor,
        operation: get("operation"),
        ingredient: get("ingredient"),
        kind: get("kind"),
        unit: get("unit"),
        quantity: get("quantity"),
        reason: get("reason", false, 500),
      });
      break;
    case "unit":
      await k.updatePreferredUnit(actor, get("ingredient"), get("preferred_unit"));
      break;
    case "barcode":
      await k.registerBarcode(
        {
          barcode: get("barcode"),
          ingredient_id: get("ingredient_id"),
          name: get("name"),
          package_quantity: get("package_quantity"),
          package_unit: get("package_unit"),
        },
        actor,
      );
      break;
    case "barcodeStatus":
      await k.setBarcodeActive(get("barcode"), status(), actor);
      break;
    case "start":
      return { id: await k.createCountSession(actor, get("notes", true, 500)) };
    case "scan": {
      const scan = await k.scanContainer(get("session_id"), get("scan_id"), get("barcode"), actor);
      return { message: scan.name + " · " + scan.quantity + " " + scan.unit };
    }
    case "undo":
      await k.undoScan(get("session_id"), get("scan_id"), actor);
      break;
    case "loose":
      await k.saveLooseCount(
        get("session_id"),
        get("ingredient_id"),
        get("quantity"),
        get("unit"),
        actor,
      );
      break;
    case "finish": {
      const mode = get("mode");
      if (mode !== "complete" && mode !== "cancel") throw Error("Invalid mode");
      await k.closeCount(get("session_id"), actor, mode);
      break;
    }
    case "supplier": {
      const website = get("website", true, 250);
      if (website && !/^https?:\/\//i.test(website)) throw Error("Invalid website");
      changed(
        await k.upsertSupplier(actor, get("id", true) || randomUUID(), {
          name: get("name", false, 120),
          contact_name: get("contact_name", true, 120),
          phone: get("phone", true, 40),
          email: get("email", true, 254),
          website,
          delivery_notes: get("delivery_notes", true),
          notes: get("notes", true),
        }),
      );
      break;
    }
    case "supplierStatus":
      changed(await k.activateSupplier(actor, get("id"), status()));
      break;
    case "link":
      changed(
        await k.linkSupplier(
          actor,
          get("supplier_id"),
          get("ingredient_id"),
          get("supplier_sku", true, 100),
        ),
      );
      break;
    case "prefer": {
      const supplier = get("supplier_id", true);
      changed(
        supplier
          ? await k.preferSupplier(actor, get("ingredient_id"), supplier)
          : await k.clearPreferredSupplier(actor, get("ingredient_id")),
      );
      break;
    }
    case "order": {
      const id = get("id", true);
      const items = lines(
        form,
        "ingredient_id",
        "quantity_ordered",
        "order_unit",
        "unit_price",
      ).map((row) => ({
        ingredient_id: row("ingredient_id"),
        quantity_ordered: row("quantity_ordered"),
        order_unit: row("order_unit"),
        unit_price: row("unit_price"),
      }));
      const draft = k.validateOrder({
        supplier_id: get("supplier_id"),
        expected_at: get("expected_at", true),
        notes: get("notes", true, 2000),
        items,
      });
      return { id: await k.writePurchaseOrder({ actor, draft, ...(id ? { id } : {}) }) };
    }
    case "transition": {
      const target = get("target");
      if (target !== "submitted" && target !== "cancelled") throw Error("Invalid status");
      await k.changePurchaseOrderStatus(get("id"), target, actor);
      break;
    }
    case "adjust": {
      const action = get("action");
      if (
        get("confirm") !== "yes" ||
        (action !== "reverse" && action !== "close") ||
        (action === "close" && form.has("receipt_id"))
      )
        throw Error("Invalid adjustment");
      await k.adjustDelivery({
        actor,
        id: orderId(get("order_id")),
        receipt: action === "reverse" ? orderId(get("receipt_id")) : null,
        expectedEventId: get("event_id", false, 19),
        reason: get("reason", false, 500),
      });
      break;
    }
    case "receive": {
      const accepted = lines(form, "line_id", "quantity", "price")
        .map((row) => ({
          id: row("line_id"),
          quantity: row("quantity"),
          price: row("price") || null,
        }))
        .filter((row) => !/^0+(\.0+)?$/.test(row.quantity));
      if (!accepted.length) throw Error("No quantities");
      await k.receiveOrder({
        actor,
        id: get("order_id"),
        receipt: get("receipt_id"),
        reference: get("reference", false, 120),
        notes: get("notes", true),
        lines: accepted,
      });
      break;
    }
    default:
      throw Error("Unsupported action");
  }
  return {};
}

async function catalogAction(
  service: NonNullable<ModuleServices["catalog"]>,
  actor: string,
  command: Command,
  form: FormData,
) {
  const { store, kitchen, sizes, prefix } = service;
  if (command === "draft") {
    const kind = field(form, "kind");
    if (kind !== "market" && kind !== "product") throw Error("Invalid listing");
    const id = field(form, "id", true);
    const revision = id ? Number(field(form, "revision")) : 0;
    const existing: ListingRow | undefined = id
      ? ((await store.list()) as ListingRow[]).find(
          (r) => r.id === id && r.revision === revision && r.kind === kind,
        )
      : undefined;
    if (id && !existing) throw Error("Stale draft");
    if (kind === "market") return { id: await store.save(actor, kind, market(form), id, revision) };
    const next = product(form, sizes, prefix);
    if (existing?.kind === "product") next.product.id = existing.draft.product.id;
    if (!(await kitchen.listCards()).some((c) => c.id === next.product.recipeId && !c.archived))
      throw Error("Invalid recipe");
    return { id: await store.save(actor, kind, next, id, revision) };
  }
  const id = field(form, "id"),
    revision = Number(field(form, "revision"));
  const rows: ListingRow[] = await store.list();
  const row = rows.find((item) => item.id === id && item.revision === revision);
  if (!row) throw Error("Stale listing");
  const approval =
    command === "withdraw"
      ? null
      : row.kind === "market"
        ? { reviewed: true }
        : review(
            row.draft,
            evidence(await kitchen.listCards(), await kitchen.listIngredients(false)),
          );
  await store.change(actor, id, revision, approval);
  return {};
}

/** Call from a host server action. Never accept a request context or actor from the form. */
export async function submitModule<R>(
  host: ModuleHost<R>,
  request: R,
  command: Command,
  input: FormData | Change,
): Promise<ActionResult> {
  const failure = {
    ok: false,
    message: "Unable to confirm this change. Refresh and check access, inputs and current records.",
  };
  if (typeof command !== "string" || !Object.hasOwn(operations, command)) return failure;
  const module = operations[command];
  let result: Partial<ActionResult> | null;
  try {
    result = await withDashboard(
      host,
      request,
      module,
      "write",
      async ({ githubActor: actor, service, links }): Promise<Partial<ActionResult> | null> => {
        // Commands can read persisted state while validating a change.
        if (!actor || !links.some((link) => link.module === module)) return null;
        if (command === "recipe" && "categories" in service && !("getAll" in input))
          return { card: await service.kitchen.saveCard(input, actor) };
        if (!(input instanceof FormData)) return null;
        // Repeated fields are only meaningful for aligned order and delivery lines.
        const repeated =
          command === "order"
            ? ["ingredient_id", "order_unit", "quantity_ordered", "unit_price"]
            : command === "receive"
              ? ["line_id", "quantity", "price"]
              : [];
        const seen = new Set<string>();
        input.forEach((value, key) => {
          if (typeof value !== "string" || (seen.has(key) && !repeated.includes(key)))
            throw Error("Invalid form");
          seen.add(key);
        });
        if (command === "price" && "recordPrice" in service && service.recordPrice) {
          const form = new FormData();
          const id = field(input, "id", false, 36);
          if (!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(id))
            return null;
          form.set("id", id);
          for (const key of ["ingredient", "date", "quantity", "unit", "dollars", "source"])
            form.set(key, field(input, key));
          await service.recordPrice(actor, form);
          return { message: "Ingredient price saved." };
        }
        if (module === "catalog" && "sizes" in service)
          return catalogAction(service, actor, command, input);
        if (module === "production" && "options" in service) {
          const intent = field(input, "intent");
          if (intent === "plan") await service.store.create(actor, input);
          else if (["pack", "close", "cancel"].includes(intent))
            await service.store.advance(actor, input);
          else return null;
          return {};
        }
        if ((module === "inventory" || module === "purchasing") && "stockName" in service)
          return kitchenAction(service.kitchen, actor, command, input);
        return null;
      },
    );
  } catch (error) {
    if (command === "price" && error instanceof InputError)
      return { ok: false, message: error.message };
    return failure;
  }
  if (!result) return failure;
  const publicChanged = module === "catalog" || module === "recipes" || command === "ingredient";
  const affected: DashboardModule[] = [module, "overview"];
  if (command === "receive" || command === "adjust") affected.push("inventory", "costing");
  if (command === "ingredient" || command === "recipe")
    affected.push("costing", "catalog", "production");
  if (module === "catalog") affected.push("production");
  try {
    await host.routes.invalidate(affected, publicChanged);
  } catch {
    return { ...result, ok: true, message: "Saved. Refresh to see the latest data." };
  }
  return { ok: true, message: "Saved.", ...result };
}
