"use client";
import { useActionState, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Card, IngredientRow, createKitchen } from "@sabersams/culina-kitchen";
import type { inventoryView, countView, orderView, recipeIngredient } from "./module-views.js";
import type { DashboardPresentation } from "@sabersams/culina-admin";
import type { Command, Dispatch, ActionResult } from "./module-actions.js";
import type { Choice, Market, Pack } from "./production-types.js";
import { Notice, type FormAction } from "./controls.js";
import { bindCatalog } from "./catalog.js";
import { bindInventoryClient } from "./inventory-client.js";
import { bindBarcodeCatalog } from "./barcode-catalog.js";
import { bindCountClient } from "./count-client.js";
import { bindSupplierClient } from "./supplier-client.js";
import { bindOrderForm } from "./order-form.js";
import { bindOrderTransitions } from "./order-transitions.js";
import { bindAdjustmentForm } from "./adjustment-form.js";
import { bindReceiveForm } from "./receive-form.js";
import { bindEditor } from "./editor.js";
import { bindForms } from "./forms.js";

type Data<K extends keyof ReturnType<typeof createKitchen>> = Awaited<
  ReturnType<ReturnType<typeof createKitchen>[K]>
>;
type View =
  | { kind: "ingredients"; rows: IngredientRow[] }
  | { kind: "stock"; data: ReturnType<typeof inventoryView> }
  | { kind: "barcodes"; data: Data<"barcodeCatalog"> }
  | {
      kind: "count";
      data: ReturnType<typeof countView>;
      ingredients: Data<"barcodeCatalog">["ingredients"];
      isOwner: boolean;
    }
  | { kind: "suppliers"; data: Data<"supplierDirectory"> }
  | { kind: "adjustment"; id: string; eventId: string; receipt?: string; closed?: boolean }
  | {
      kind: "order";
      options: Data<"purchaseOrderOptions">;
      detail: ReturnType<typeof orderView> | null;
      receiptId: string;
    }
  | {
      kind: "recipes";
      cards: Card[];
      stock: ReturnType<typeof recipeIngredient>[];
      categories: readonly string[];
      allowIngredient: boolean;
    }
  | {
      kind: "price";
      id: string;
      today: string;
      ingredients: { id: string; name: string; preferred: string; units: string[] }[];
    }
  | { kind: "plan"; id: string; markets: Market[]; choices: Choice[] }
  | {
      kind: "progress";
      id: string;
      stage:
        | { intent: "pack"; sizes: Pack[]; expected: number }
        | { intent: "close"; sizes: Pack[]; prepared: number };
    };

export function Submit({
  dispatch,
  command,
  children,
}: {
  dispatch: Dispatch;
  command: Command;
  children: ReactNode;
}) {
  const [state, submit, busy] = useActionState(
    async (_: ActionResult, form: FormData) => dispatch(command, form),
    { ok: false, message: "" },
  );
  return (
    <form action={submit}>
      <fieldset disabled={busy} className="culina-action">
        {children}
      </fieldset>
      {state.message && <Notice error={!state.ok}>{state.message}</Notice>}
    </form>
  );
}

function PriceForm({
  view,
  dispatch,
}: {
  view: Extract<View, { kind: "price" }>;
  dispatch: Dispatch;
}) {
  const [id, setId] = useState(view.id);
  const [selected, setSelected] = useState("");
  const ingredient = view.ingredients.find((row) => row.id === selected);
  return (
    <Submit
      command="price"
      dispatch={async (command, input) => {
        const result = await dispatch(command, input);
        if (result.ok) {
          setId(crypto.randomUUID());
          setSelected("");
        }
        return result;
      }}
    >
      <legend>Record an ingredient price</legend>
      <input type="hidden" name="id" value={id} />
      <label>
        Ingredient
        <select
          name="ingredient"
          required
          value={ingredient?.id ?? ""}
          onChange={(event) => setSelected(event.target.value)}
        >
          <option value="">Choose an ingredient</option>
          {view.ingredients.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Purchase date (Pacific)
        <input type="date" required name="date" max={view.today} defaultValue={view.today} />
      </label>
      <label>
        Quantity purchased
        <input type="number" required name="quantity" min="0.000001" step="0.000001" />
      </label>
      <label>
        Unit
        <select
          key={ingredient?.id}
          name="unit"
          required
          disabled={!ingredient}
          defaultValue={ingredient?.preferred}
        >
          {ingredient?.units.map((unit) => (
            <option key={unit}>{unit}</option>
          ))}
        </select>
      </label>
      <label>
        Total paid (USD)
        <input type="number" required name="dollars" min="0" step="0.01" />
      </label>
      <label>
        Source
        <input required name="source" maxLength={120} placeholder="Invoice or supplier" />
      </label>
      <button>Save ingredient price</button>
    </Submit>
  );
}

// Keep the binder instances stable when a refreshed snapshot arrives mid-scan.
export function Workflow({
  view,
  dispatch,
  stockName = "stock",
  path,
  preferredUnits,
  cardSize,
}: {
  view: View;
  dispatch: Dispatch;
  stockName?: string;
  path: string;
  preferredUnits?: DashboardPresentation["preferredUnits"] | undefined;
  cardSize?: DashboardPresentation["print"]["cardSize"] | undefined;
}) {
  const [error, setError] = useState("");
  const categories = view.kind === "recipes" ? JSON.stringify(view.categories) : "[]";
  const allowIngredient = view.kind === "recipes" && view.allowIngredient;
  const controls = useMemo(() => {
    const action =
      (command: Command): FormAction =>
      (_, form) =>
        dispatch(command, form);
    const direct = (command: Command) => async (form: FormData) => {
      const result = await dispatch(command, form);
      setError(result.ok ? "" : result.message);
    };
    const changeIngredient = async (form: FormData) => {
      const result = await dispatch("ingredient", form);
      return { id: result.id ?? "", error: result.ok ? "" : result.message };
    };
    const barcodeHref = path + "?view=barcodes";
    const labels: string[] = JSON.parse(categories);
    let operation = "";
    return {
      Catalog: bindCatalog({ stockName, changeIngredient, barcodeHref, preferredUnits }),
      Inventory: bindInventoryClient({
        stockName,
        locationLabel: (id) => id,
        savePreferredUnit: action("unit"),
        saveMovement: async (_, form) => {
          operation ||= crypto.randomUUID();
          form.set("operation", operation);
          const result = await dispatch("movement", form);
          if (result.ok) operation = "";
          return result;
        },
      }),
      Barcodes: bindBarcodeCatalog({
        saveBarcodePackage: action("barcode"),
        changeBarcodeStatus: direct("barcodeStatus"),
      }),
      Count: bindCountClient({
        stockName,
        barcodeHref,
        saveLoose: action("loose"),
        finishCount: action("finish"),
        removeScan: direct("undo"),
        submitScan: (id, scan, raw) => {
          const form = new FormData();
          form.set("session_id", id);
          form.set("scan_id", scan);
          form.set("barcode", raw);
          return dispatch("scan", form);
        },
      }),
      Suppliers: bindSupplierClient({
        saveSupplier: action("supplier"),
        setSupplierActive: direct("supplierStatus"),
        saveSupplierIngredient: action("link"),
        savePreferredSupplier: action("prefer"),
      }),
      Order: bindOrderForm({
        savePurchaseOrder: action("order"),
        suppliersHref: path + "?view=suppliers",
      }),
      Transitions: bindOrderTransitions({ transitionPurchaseOrder: action("transition") }),
      Adjustment: bindAdjustmentForm({ correctOrder: action("adjust") }),
      Receive: bindReceiveForm({ stockName, receiveDelivery: action("receive") }),
      Editor: bindEditor({
        categories: labels,
        defaultCategory: labels[0] ?? "",
        allowIngredient,
        preferredUnits,
        cardSize,
        photoPath: (path === "/" ? "" : path) + "/photo",
        createPortal,
        changeIngredient,
        changeRecipe: async (change) => {
          const result = await dispatch("recipe", change);
          return { card: result.card ?? null, error: result.ok ? "" : result.message };
        },
      }),
      ...bindForms({
        updateProduction: async (_, form) => {
          const result = await dispatch("batch", form);
          return result.ok ? "" : result.message;
        },
      }),
    };
  }, [dispatch, stockName, path, categories, allowIngredient, preferredUnits, cardSize]);
  function screen() {
    switch (view.kind) {
      case "ingredients":
        return (
          <controls.Catalog
            rows={view.rows.map((row) => ({ ...row, recipes: [] }))}
            recipes={false}
            purchasing={false}
          />
        );
      case "stock":
        return <controls.Inventory {...view.data} />;
      case "barcodes":
        return <controls.Barcodes {...view.data} />;
      case "count":
        return (
          <controls.Count
            key={view.data.session.id}
            data={view.data}
            ingredients={view.ingredients}
            isOwner={view.isOwner}
          />
        );
      case "suppliers":
        return <controls.Suppliers {...view.data} />;
      case "adjustment":
        return <controls.Adjustment key={view.eventId} {...view} />;
      case "recipes":
        return <controls.Editor cards={view.cards} stock={view.stock} />;
      case "price":
        return <PriceForm view={view} dispatch={dispatch} />;
      case "plan":
        return <controls.Planner id={view.id} markets={view.markets} choices={view.choices} />;
      case "progress":
        return <controls.Progress id={view.id} stage={view.stage} />;
      case "order": {
        const detail = view.detail;
        if (!detail) return <controls.Order options={view.options} />;
        const { order, items } = detail;
        return (
          <>
            {order.status === "draft" && (
              <controls.Order key={order.id} options={view.options} order={order} items={items} />
            )}
            {["draft", "submitted"].includes(order.status) && (
              <controls.Transitions id={order.id} status={order.status} itemsCount={items.length} />
            )}
            {["submitted", "partially_received"].includes(order.status) && (
              <controls.Receive
                key={view.receiptId}
                id={order.id}
                items={items}
                receiptId={view.receiptId}
              />
            )}
          </>
        );
      }
    }
  }
  return (
    <div className="culina-workflow">
      {error && <Notice error>{error}</Notice>}
      {screen()}
    </div>
  );
}
