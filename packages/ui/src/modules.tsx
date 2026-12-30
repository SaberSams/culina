/** Server entry only. Pass a host server action as dispatch, never a database service. */
import {
  cardView,
  recipeIngredient,
  ingredientView,
  inventoryView,
  barcodeView,
  countView,
  countIngredient,
  supplierView,
  orderView,
  orderOptions,
} from "./module-views.js";
import { randomUUID } from "node:crypto";
import type { ReactElement, ReactNode } from "react";
import type { OrderDetail } from "@sabersams/culina-kitchen";
import {
  configureDashboard,
  withDashboard,
  type DashboardConfig,
  type DashboardRoutes,
  type DashboardModule,
  type DashboardPresentation,
} from "@sabersams/culina-admin";
import { moduleRegistry } from "@sabersams/culina-admin/registry";
import { estimate, pacificDay, validDay, usd } from "@sabersams/culina-costing";
import { compatibleUnits } from "@sabersams/culina-core/units";
import { Calculator } from "@sabersams/culina-costing/calculator";
import { AdminTheme, Dashboard, DashboardState, Metrics } from "./index.js";
import { Field, FormSection, TableRegion } from "./controls.js";
import { Workflow, Submit } from "./workflows.js";
import type { Pack } from "./production-types.js";
import type { Dispatch, ModuleHost, ModuleServices, ListingRow } from "./module-actions.js";
export {
  submitModule,
  type ModuleHost,
  type ModuleServices,
  type Dispatch,
  type Command,
  type ActionResult,
} from "./module-actions.js";

export type ModuleQuery = { view?: string; id?: string; day?: string; runs?: string };
/** Presentation frame, created only inside the authorized read boundary. */
export type ModuleFrame = Readonly<{
  brand: string;
  presentation?: DashboardPresentation | undefined;
  theme: { accent: string; sidebar: string };
  title: string;
  subtitle: string;
  active: string;
  links: readonly { module: DashboardModule; label: string; href: string }[];
  content: ReactNode;
}>;
export type ModuleFrameRenderer = (frame: ModuleFrame) => ReactElement;
type Screen = {
  path: string;
  query: ModuleQuery;
  dispatch: Dispatch;
  write: boolean;
  actor: string;
  modules: DashboardModule[];
  presentation: DashboardPresentation | undefined;
};
type Service<K extends DashboardModule> = NonNullable<ModuleServices[K]>;
const empty = (message: string) => <DashboardState kind="empty">{message}</DashboardState>;
const missing = () => empty("This record is unavailable. Return to the list and refresh.");
function grid(caption: string, columns: string[], rows: ReactNode[][]) {
  if (!rows.length) return empty("No " + caption.toLowerCase() + " yet.");
  return (
    <TableRegion caption={caption}>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((value, j) => (
              <td key={j}>{value ?? "Unknown"}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </TableRegion>
  );
}
function tabs(path: string, view: string, items: Record<string, string>) {
  return (
    <nav className="culina-tabs" aria-label="Module sections">
      {Object.entries(items).map(([key, label]) => (
        <a key={key} href={path + "?view=" + key} aria-current={view === key ? "page" : undefined}>
          {label}
        </a>
      ))}
    </nav>
  );
}
async function inventory({ kitchen: k, stockName }: Service<"inventory">, screen: Screen) {
  const {
    path,
    query: { id, view = "stock" },
    dispatch,
    write,
    actor,
    presentation,
  } = screen;
  const props = { dispatch, path, stockName, preferredUnits: presentation?.preferredUnits };
  async function section() {
    switch (view) {
      case "ingredients": {
        const rows = await k.listIngredients(false);
        return write ? (
          <Workflow {...props} view={{ kind: "ingredients", rows: rows.map(ingredientView) }} />
        ) : (
          grid(
            "Ingredients",
            ["Ingredient", "Category", "Status"],
            rows.map((i) => [i.name, i.category, i.archived ? "Archived" : "Active"]),
          )
        );
      }
      case "stock": {
        const data = await k.inventoryDetails();
        if (!data.balances.length) return empty("Add an ingredient to start tracking stock.");
        return write ? (
          <Workflow {...props} view={{ kind: "stock", data: inventoryView(data) }} />
        ) : (
          grid(
            "Balances",
            ["Ingredient", "Quantity", "Unit"],
            data.balances.map((b) => [b.name, b.quantity, b.unit]),
          )
        );
      }
      case "barcodes": {
        const data = await k.barcodeCatalog();
        if (!data.ingredients.length)
          return empty("Add an ingredient before registering packages.");
        return write ? (
          <Workflow {...props} view={{ kind: "barcodes", data: barcodeView(data) }} />
        ) : (
          grid(
            "Barcodes",
            ["Code", "Package", "Ingredient"],
            data.products.map((p) => [p.barcode, p.name, p.ingredient_name]),
          )
        );
      }
      case "counts": {
        if (id) {
          const data = await k.readCountSession(id);
          if (!data) return missing();
          if (!write || data.session.actor_id !== actor)
            return grid(
              "Count totals",
              ["Ingredient", "Total", "Unit"],
              data.totals.map((t) => [t.ingredient_name, t.total_base, t.unit]),
            );
          const { ingredients } = await k.barcodeCatalog();
          return (
            <Workflow
              {...props}
              view={{
                kind: "count",
                data: countView(data),
                ingredients: ingredients.map(countIngredient),
                isOwner: true,
              }}
            />
          );
        }
        const sessions = await k.listCountSessions();
        return (
          <>
            {write && (
              <Submit dispatch={dispatch} command="start">
                <label>
                  Count notes <Field name="notes" maxLength={500} />
                </label>
                <button>Start count</button>
              </Submit>
            )}
            {grid(
              "Count sessions",
              ["Started", "Location", "Status"],
              sessions.map((s) => [
                <a href={path + "?view=counts&id=" + encodeURIComponent(s.id)}>{s.created_at}</a>,
                s.location_name,
                s.status,
              ]),
            )}
          </>
        );
      }
      default:
        return missing();
    }
  }
  return (
    <>
      {tabs(path, view, {
        stock: "Stock",
        ingredients: "Ingredients",
        barcodes: "Barcodes",
        counts: "Counts",
      })}
      {await section()}
    </>
  );
}

function deliveryHistory(
  { order, receipts, events }: OrderDetail,
  { path, dispatch, write }: Screen,
) {
  if (!receipts.length) return null;
  const eventId = events[0]?.id ?? "0";
  const closed = events.find((event) => event.action === "remainder_closed");
  const reversals = new Map(
    events.filter((e) => e.action === "receipt_reversed").map((e) => [e.receipt_id, e]),
  );
  const reversible = ["partially_received", "received", "closed"].includes(order.status);
  return (
    <>
      <h3>Delivery history</h3>
      {closed && <p>Remainder closed · {closed.reason}</p>}
      {write && order.status === "partially_received" && (
        <Workflow
          path={path}
          dispatch={dispatch}
          view={{ kind: "adjustment", id: order.id, eventId }}
        />
      )}
      {receipts.map((receipt) => (
        <article className="admin-card" key={receipt.id}>
          <h4>
            {receipt.reference} · {receipt.reversed ? "Reversed" : "Active"}
          </h4>
          <p>{receipt.contents}</p>
          {receipt.notes && <p>{receipt.notes}</p>}
          {receipt.reversed && <p>{reversals.get(receipt.id)?.reason}</p>}
          {write && reversible && !receipt.reversed && (
            <Workflow
              path={path}
              dispatch={dispatch}
              view={{
                kind: "adjustment",
                id: order.id,
                eventId,
                receipt: receipt.id,
                closed: order.status === "closed",
              }}
            />
          )}
        </article>
      ))}
    </>
  );
}

async function purchasing({ kitchen: k, stockName }: Service<"purchasing">, screen: Screen) {
  const {
    path,
    query: { view = "orders", id },
    write,
    dispatch,
  } = screen;
  const props = { path, stockName, dispatch };
  const nav = tabs(path, view, { orders: "Purchase orders", suppliers: "Suppliers" });
  if (view === "suppliers") {
    const data = await k.supplierDirectory();
    return (
      <>
        {nav}
        {write ? (
          <Workflow {...props} view={{ kind: "suppliers", data: supplierView(data) }} />
        ) : (
          grid(
            "Suppliers",
            ["Name", "Status"],
            data.suppliers.map((s) => [s.name, s.active ? "Active" : "Inactive"]),
          )
        )}
      </>
    );
  }
  if (view !== "orders") return missing();
  const detail = id ? await k.purchaseOrderDetail(id) : null;
  if (id && !detail)
    return (
      <>
        {nav}
        {missing()}
      </>
    );
  return (
    <>
      {nav}
      {detail ? (
        <>
          <h2>
            {detail.order.supplier_name} · {detail.order.status}
          </h2>
          {grid(
            "Order lines",
            ["Ingredient", "Ordered", "Received", "Unit"],
            detail.items.map((i) => [
              i.ingredient_name,
              i.quantity_ordered,
              i.quantity_received,
              i.unit,
            ]),
          )}
        </>
      ) : (
        grid(
          "Orders",
          ["Supplier", "Created", "Status"],
          (await k.purchaseOrderList()).map((o) => [
            <a href={path + "?view=orders&id=" + encodeURIComponent(o.id)}>{o.supplier_name}</a>,
            o.created_at,
            o.status,
          ]),
        )
      )}
      {write &&
        (!detail || ["draft", "submitted", "partially_received"].includes(detail.order.status)) && (
          <Workflow
            {...props}
            view={{
              kind: "order",
              detail: detail ? orderView(detail) : null,
              options: orderOptions(await k.purchaseOrderOptions()),
              receiptId: randomUUID(),
            }}
          />
        )}
      {detail && deliveryHistory(detail, screen)}
    </>
  );
}

async function recipes(
  { kitchen, categories }: Service<"recipes">,
  { dispatch, path, write, modules, presentation }: Screen,
) {
  const cards = await kitchen.listCards();
  if (write) {
    const allowIngredient = modules.includes("inventory");
    const stock = (await kitchen.listIngredients(false)).map((row) =>
      recipeIngredient(row, allowIngredient),
    );
    return (
      <Workflow
        dispatch={dispatch}
        path={path}
        preferredUnits={presentation?.preferredUnits}
        cardSize={presentation?.print.cardSize}
        view={{ kind: "recipes", cards: cards.map(cardView), categories, stock, allowIngredient }}
      />
    );
  }
  const active = cards.filter((c) => !c.archived);
  if (!active.length) return empty("No active recipes yet.");
  return (
    <>
      {active.map(({ id, reference, body }) => (
        <details key={id}>
          <summary>
            {reference} · {body.name}
          </summary>
          <p>Yield · {body.yield}</p>
          <ul>
            {body.lines.map((line, i) => (
              <li key={i}>
                {line.amount} {line.label}
              </li>
            ))}
          </ul>
          <ol>
            {body.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          <p>{body.method}</p>
          <p>{body.storage}</p>
          <p>{body.allergenNote}</p>
        </details>
      ))}
    </>
  );
}

// Client props can be serialized even when the corresponding fields never render.
function calculatorView({ cents, perPiece, issues, parts }: ReturnType<typeof estimate>) {
  return {
    cents,
    perPiece,
    issues,
    parts: parts.map(({ label, cents, quote }) => ({
      label,
      cents,
      quote: { date: quote.date, source: quote.source },
    })),
  };
}

async function costing(service: Service<"costing">, screen: Screen) {
  const estimateView = await estimator(service, screen);
  if (!screen.write) return estimateView;
  const ingredients = (await service.kitchen.listIngredients(false))
    .filter((i) => !i.archived)
    .map(({ id, name, unit, preferred_unit, package_unit }) => ({
      id,
      name,
      preferred: preferred_unit,
      units: compatibleUnits(unit, preferred_unit, package_unit),
    }));
  return (
    <>
      {ingredients.length ? (
        <Workflow
          path={screen.path}
          dispatch={screen.dispatch}
          view={{ kind: "price", id: randomUUID(), today: pacificDay(), ingredients }}
        />
      ) : (
        empty("Add an active ingredient before recording a price.")
      )}
      {estimateView}
    </>
  );
}

async function estimator(
  { kitchen, quotes }: Service<"costing">,
  { query, path, presentation }: Screen,
) {
  const cards = await kitchen.listCards(),
    active = cards.filter((c) => !c.archived);
  if (!active.length) return empty("Add an active recipe to estimate costs.");
  const id = query.id ?? active[0]!.id,
    day =
      query.day ??
      (presentation
        ? new Intl.DateTimeFormat("sv-SE", { timeZone: presentation.timeZone }).format(new Date())
        : pacificDay()),
    runs = query.runs ?? "1";
  const valid = validDay(day) && /^[1-9]\d{0,5}$/.test(runs) && active.some((c) => c.id === id);
  return (
    <>
      <form action={path} method="get">
        <FormSection legend="Ingredient estimate">
          <label>
            Recipe
            <select name="id" defaultValue={id}>
              {active.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.body.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Price date
            <Field type="date" required name="day" defaultValue={day} />
          </label>
          <label>
            Batches
            <Field type="number" required name="runs" min={1} max={999999} defaultValue={runs} />
          </label>
          <button>Calculate</button>
        </FormSection>
      </form>
      {valid ? (
        <Calculator
          key={[id, day, runs].join(":")}
          estimate={calculatorView(estimate(cards, await quotes(), id, day, Number(runs)))}
        />
      ) : (
        empty("Check the recipe, date and batch count.")
      )}
    </>
  );
}

/** Serve private photos only on an authorized recipe route. */
export async function recipePhoto<R>(host: ModuleHost<R>, request: R, id: string) {
  return withDashboard(host, request, "recipes", "read", async ({ service }) => {
    const card = (await service.kitchen.listCards()).find((c) => c.id === id);
    if (!card || card.archived || !card.has_photo) return null;
    const photo = await service.kitchen.readPhoto(id);
    return photo ? new Uint8Array(photo) : null;
  });
}

function packView({ label, units, count }: Pack) {
  return { label, units, count };
}

type Batch = {
  id: string;
  state: string;
  plan: {
    name: string;
    expected: number;
    planned: Pack[];
    lines: { amount: string; label: string }[];
    steps: string[];
    costing?: { cents: number | null };
  };
  actual: { prepared: number; packed: Pack[] } | null;
};
async function batches(
  { store, options }: Service<"production">,
  { dispatch, path, write, modules }: Screen,
) {
  const rows: Batch[] = await store.list();
  const inputs = write ? await options() : null;
  return (
    <>
      {inputs &&
        (inputs.markets.length && inputs.choices.length ? (
          <Workflow
            path={path}
            dispatch={dispatch}
            view={{
              kind: "plan",
              id: randomUUID(),
              markets: inputs.markets.map(({ id, name, date, revision }) => ({
                id,
                name,
                date,
                revision,
              })),
              choices: inputs.choices.map(
                ({ id, name, revision, cardRevision, yield: output, reference, sizes }) => ({
                  id,
                  name,
                  revision,
                  cardRevision,
                  yield: output,
                  reference,
                  sizes: sizes.map(({ label, units }) => ({ label, units })),
                }),
              ),
            }}
          />
        ) : (
          empty("Planning requires a market and a product linked to a recipe.")
        ))}
      {!rows.length && empty("No production batches yet.")}
      {rows.map(({ id, state, plan, actual }) => (
        <details key={id}>
          <summary>
            {plan.name} · {state} · {plan.expected} pieces
          </summary>
          {modules.includes("costing") && (
            <p>
              {plan.costing?.cents == null
                ? "Cost incomplete"
                : "Frozen cost " + usd(plan.costing.cents)}
            </p>
          )}
          <ul>
            {plan.lines.map((l, i) => (
              <li key={i}>
                {l.amount} {l.label}
              </li>
            ))}
          </ul>
          <ol>
            {plan.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          {write && state === "planned" && (
            <Workflow
              path={path}
              dispatch={dispatch}
              view={{
                kind: "progress",
                id,
                stage: {
                  intent: "pack",
                  sizes: plan.planned.map(packView),
                  expected: plan.expected,
                },
              }}
            />
          )}
          {write && state === "packed" && actual && (
            <Workflow
              path={path}
              dispatch={dispatch}
              view={{
                kind: "progress",
                id,
                stage: {
                  intent: "close",
                  sizes: actual.packed.map(packView),
                  prepared: actual.prepared,
                },
              }}
            />
          )}
        </details>
      ))}
    </>
  );
}

async function catalog({ store, kitchen, sizes }: Service<"catalog">, { write, dispatch }: Screen) {
  const rows: ListingRow[] = await store.list();
  const cards = write ? (await kitchen.listCards()).filter((c) => !c.archived) : [];
  function draftForm(kind: "market" | "product", row?: ListingRow) {
    const market = row?.kind === "market" ? row.draft : undefined;
    const product = row?.kind === "product" ? row.draft : undefined;
    if (kind === "product" && (!cards.length || !Object.keys(sizes).length))
      return empty("Product drafts need an active card and package sizes.");
    return (
      <details>
        <summary>
          {row ? "Edit" : "New"} {kind}
        </summary>
        <Submit key={row?.revision} command="draft" dispatch={dispatch}>
          <input type="hidden" name="kind" value={kind} />
          {row && (
            <>
              <input type="hidden" name="id" value={row.id} />
              <input type="hidden" name="revision" value={row.revision} />
              <p>Saving an edit removes publication and requires fresh approval.</p>
            </>
          )}
          <label>
            Name
            <Field required name="name" defaultValue={market?.name ?? product?.product.name} />
          </label>
          {kind === "market" ? (
            <>
              <label>
                Address
                <Field required name="address" defaultValue={market?.address} />
              </label>
              <label>
                Date
                <Field required name="date" type="date" defaultValue={market?.date} />
              </label>
              <label>
                Start
                <Field required name="start" type="time" defaultValue={market?.start} />
              </label>
              <label>
                End
                <Field required name="end" type="time" defaultValue={market?.end} />
              </label>
            </>
          ) : (
            <>
              <label>
                Recipe
                <select name="recipe" required defaultValue={product?.product.recipeId ?? ""}>
                  <option value="">Choose a recipe</option>
                  {cards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.body.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Category
                <Field name="category" required defaultValue={product?.product.category} />
              </label>
              <label>
                Description
                <textarea required name="description" defaultValue={product?.product.description} />
              </label>
              {Object.entries(sizes).map(([units, label]) => {
                const variant = product?.product.variants.find((v) => v.units === Number(units));
                return (
                  <div key={units}>
                    <label>
                      {label} (USD)
                      <Field
                        name={"price" + units}
                        type="number"
                        min="0"
                        step="0.01"
                        defaultValue={variant ? (variant.priceCents / 100).toFixed(2) : ""}
                      />
                    </label>
                    <label>
                      <Field
                        type="checkbox"
                        name={"sold" + units}
                        defaultChecked={variant?.available === false}
                      />{" "}
                      Sold out
                    </label>
                  </div>
                );
              })}
              {Object.entries({
                ingredients: "Ingredient statement",
                crossContact: "Cross-contact statement",
                dietary: "Dietary statement",
              }).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <textarea
                    name={key}
                    defaultValue={product?.claims.find((c) => c.kind === key)?.text}
                  />
                </label>
              ))}
            </>
          )}
          <button>Save {kind} draft</button>
        </Submit>
      </details>
    );
  }
  return (
    <>
      <p>
        Market and event schedules are public listing drafts, not employee shifts. Review product
        prices before approving publication.
      </p>
      {write && draftForm("market")}
      {write && draftForm("product")}
      {!rows.length && empty("No listings yet.")}
      {rows.map((row) => (
        <details key={row.id}>
          <summary>
            {row.kind === "market" ? row.draft.name : row.draft.product.name} ·{" "}
            {row.visible ? "Published" : "Draft"}
          </summary>
          {row.kind === "market" ? (
            <p>
              {row.draft.address} · {row.draft.date} · {row.draft.start}–{row.draft.end}
            </p>
          ) : (
            <>
              <p>
                {row.draft.product.category} · {row.draft.product.description}
              </p>
              {row.draft.product.variants.map((v) => (
                <p key={v.id}>
                  {v.label} · {usd(v.priceCents)}
                  {!v.available && " · Sold out"}
                </p>
              ))}
              {row.draft.claims.map((c) => (
                <p key={c.kind}>
                  {c.kind} · {c.text}
                </p>
              ))}
            </>
          )}
          {write && draftForm(row.kind, row)}
          {write && (
            <Submit command={row.visible ? "withdraw" : "publish"} dispatch={dispatch}>
              <input type="hidden" name="id" value={row.id} />
              <input type="hidden" name="revision" value={row.revision} />
              <button>{row.visible ? "Withdraw listing" : "Approve and publish"}</button>
            </Submit>
          )}
        </details>
      ))}
    </>
  );
}

/** Resolve the installation and principal again for each screen, including direct links. */
export async function renderModule<R>(
  host: ModuleHost<R>,
  request: R,
  module: DashboardModule,
  dispatch: Dispatch,
  query: ModuleQuery = {},
  compose?: ModuleFrameRenderer,
) {
  async function load<K extends DashboardModule>(
    key: K,
    render: (service: Service<K>, screen: Screen) => Promise<ReactNode>,
  ) {
    return withDashboard(
      host,
      request,
      key,
      "read",
      async ({
        service,
        theme,
        brand,
        active,
        links,
        principal,
        githubActor,
        canWrite,
        presentation,
      }) => {
        const title = links.find((link) => link.module === key)!.label;
        let write = false;
        let content: ReactNode;
        try {
          write =
            !!githubActor &&
            (key !== "costing" ||
              ("recordPrice" in service && typeof service.recordPrice === "function")) &&
            (await canWrite());
          content = await render(service, {
            path: active,
            query,
            dispatch,
            write,
            actor: principal.actorId,
            modules: links.map((link) => link.module),
            presentation,
          });
        } catch (error) {
          // Keep the legacy renderer's error behavior. A custom frame may show
          // safe feedback in an already authorized shell, never raw errors.
          if (!compose) throw error;
          content = (
            <DashboardState kind="error">
              Unable to load this screen. Refresh to try again.
            </DashboardState>
          );
        }
        const frame = {
          brand,
          presentation,
          theme,
          title,
          active,
          links,
          subtitle: write ? "Manage" : "Read only",
          content: (
            <div className={key === "recipes" ? "culina-module kitchen" : "culina-module"}>
              {content}
            </div>
          ),
        };
        if (compose) return compose(frame);
        return (
          <AdminTheme theme={theme}>
            <Dashboard
              brand={brand}
              logo={presentation?.logo}
              title={title}
              subtitle={frame.subtitle}
              actions={null}
              active={active}
              links={links}
            >
              {frame.content}
            </Dashboard>
          </AdminTheme>
        );
      },
    );
  }
  try {
    switch (module) {
      case "overview":
        return await load("overview", async (service, { modules }) => {
          const items = (await Promise.all(modules.map((key) => service.metrics(key)))).flat();
          return items.length ? <Metrics items={items} /> : empty("No metrics available yet.");
        });
      case "inventory":
        return await load("inventory", inventory);
      case "purchasing":
        return await load("purchasing", purchasing);
      case "recipes":
        return await load("recipes", recipes);
      case "costing":
        return await load("costing", costing);
      case "production":
        return await load("production", batches);
      case "catalog":
        return await load("catalog", catalog);
      default:
        return null;
    }
  } catch (error) {
    // A custom host handles pre-authorization infrastructure failures.
    if (compose) throw error;
    return (
      <DashboardState kind="error">
        Unable to load this screen. Refresh to try again.
      </DashboardState>
    );
  }
}

function methods<T extends object>(adapter: T, ...names: (keyof T & string)[]) {
  for (const name of names)
    if (typeof adapter?.[name] !== "function") throw Error("Missing module method: " + name);
}

// Configuration families can be shared without sharing service methods or authorization.
function validateOptions(key: DashboardModule, service: Service<DashboardModule>) {
  switch (moduleRegistry[key].configuration) {
    case "none":
      return;
    case "stock":
      if (
        !("stockName" in service) ||
        typeof service.stockName !== "string" ||
        !service.stockName.trim()
      )
        throw Error("Missing stock label");
      return;
    case "categories": {
      if (!("categories" in service)) throw Error("Invalid recipe categories");
      const { categories } = service;
      if (
        !Array.isArray(categories) ||
        !categories.length ||
        categories.some(
          (c) => typeof c !== "string" || c.trim() !== c || c.length > 60 || !/^[a-z]/i.test(c),
        ) ||
        new Set(categories.map((c) => c[0]!.toUpperCase())).size !== categories.length
      )
        throw Error("Invalid recipe categories");
      return;
    }
    case "listings": {
      if (!("prefix" in service) || !("sizes" in service)) throw Error("Invalid listing settings");
      const { prefix, sizes } = service;
      if (typeof prefix !== "string" || !/^[a-z][a-z0-9-]{0,43}$/.test(prefix))
        throw Error("Invalid product prefix");
      if (
        !sizes ||
        Array.isArray(sizes) ||
        !Object.keys(sizes).length ||
        Object.entries(sizes).some(
          ([n, label]) =>
            !/^[1-9]\d{0,5}$/.test(n) ||
            typeof label !== "string" ||
            !label.trim() ||
            label.length > 80,
        )
      )
        throw Error("Invalid package sizes");
      return;
    }
  }
}

/** Run once per deployment configuration, before accepting requests. No adapter is invoked except routing. */
export function configureModules(
  config: DashboardConfig,
  routes: DashboardRoutes,
  services: ModuleServices,
) {
  const dashboard = configureDashboard(config, routes, services);
  const modules = dashboard.links.map((link) => link.module);
  for (const key of modules) {
    validateOptions(key, services[key]!);
    switch (key) {
      case "overview":
        methods(services.overview, "metrics");
        break;
      case "inventory":
      case "purchasing": {
        const { kitchen } = services[key]!;
        if (key === "inventory")
          methods(
            kitchen,
            "listIngredients",
            "saveIngredient",
            "inventoryDetails",
            "recordMovement",
            "updatePreferredUnit",
            "barcodeCatalog",
            "registerBarcode",
            "setBarcodeActive",
            "listCountSessions",
            "createCountSession",
            "readCountSession",
            "scanContainer",
            "undoScan",
            "saveLooseCount",
            "closeCount",
          );
        else
          methods(
            kitchen,
            "supplierDirectory",
            "upsertSupplier",
            "activateSupplier",
            "linkSupplier",
            "preferSupplier",
            "clearPreferredSupplier",
            "purchaseOrderList",
            "purchaseOrderDetail",
            "purchaseOrderOptions",
            "validateOrder",
            "writePurchaseOrder",
            "changePurchaseOrderStatus",
            "adjustDelivery",
            "receiveOrder",
          );
        break;
      }
      case "recipes": {
        const { kitchen } = services.recipes!;
        methods(kitchen, "listCards", "listIngredients", "readPhoto", "saveCard");
        break;
      }
      case "costing":
        methods(services.costing!, "quotes");
        methods(services.costing!.kitchen, "listCards");
        if (services.costing!.recordPrice !== undefined) {
          methods(services.costing!, "recordPrice");
          methods(services.costing!.kitchen, "listIngredients");
        }
        break;
      case "catalog": {
        const { store, kitchen } = services.catalog!;
        methods(store, "list", "save", "change");
        methods(kitchen, "listCards", "listIngredients");
        break;
      }
      case "production":
        methods(services.production!, "options");
        methods(services.production!.store, "list", "create", "advance");
        break;
    }
  }
  return modules;
}
