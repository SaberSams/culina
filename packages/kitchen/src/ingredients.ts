import { isDecimal } from "./decimal-validation.mjs";
import { withTransaction, requireActiveOwner } from "./transaction.js";
import { randomUUID } from "node:crypto";
import { assertCompatible, UNIT_FACTORS, unitDefinition } from "@sabersams/culina-core/units";
import type { KitchenSettings, PoolClient } from "./driver.js";
/** Reads the operational ingredient catalog and applies owner edits without replacing stock or links. */

export class IngredientError extends Error {}
export type IngredientRow = {
  id: string;
  name: string;
  category: string;
  description: string;
  storage_guidance: string;
  allergens: string[];
  allergens_verified: boolean;
  archived: boolean;
  revision: number;
  unit: string;
  preferred_unit: string;
  package_unit: string | null;
  par: string | null;
  reorder: string | null;
  suppliers: string | null;
  quantity: string | null;
  packages: string | null;
};

export function createIngredients({ db, locationId }: KitchenSettings) {
  async function listIngredients(includeSuppliers = true): Promise<IngredientRow[]> {
    const sql = db.sql();
    // Decimal division stays in PostgreSQL. Never write a rounded display value back on a name edit.
    const rows =
      await sql`SELECT i.id,i.name,i.category,i.description,i.storage_guidance,i.allergens,
 i.allergens_verified,i.archived,i.revision,i.unit,i.preferred_unit,i.package_unit,balance.quantity::text AS quantity,
 trim_scale(round(i.par_level/f.factor,6))::text AS par,
 trim_scale(round(i.reorder_point/f.factor,6))::text AS reorder,
 CASE WHEN ${includeSuppliers}::boolean THEN (SELECT string_agg(s.name || CASE WHEN p.supplier_id=s.id THEN ' (preferred)' ELSE '' END, ', ' ORDER BY s.name)
 FROM supplier_ingredients si JOIN suppliers s ON s.id=si.supplier_id
 LEFT JOIN ingredient_supplier_preferences p ON p.ingredient_id=si.ingredient_id
 WHERE si.ingredient_id=i.id AND s.active) END AS suppliers,
 (SELECT string_agg(b.name || ' · ' || trim_scale(b.package_quantity)::text || ' ' || b.package_unit || ' · ' || b.barcode, ', ' ORDER BY b.name)
 FROM barcode_packages b WHERE b.ingredient_id=i.id AND b.active) AS packages
 FROM ingredient_catalog i LEFT JOIN inventory_balances balance ON balance.ingredient_id=i.id AND balance.location_id=${locationId} CROSS JOIN LATERAL
 (SELECT (${JSON.stringify(UNIT_FACTORS)}::jsonb->i.preferred_unit->>'factor')::numeric AS factor) f
 ORDER BY lower(i.name)`;
    return rows as IngredientRow[];
  }

  function field(form: FormData, key: string, max: number, required = false) {
    const value = String(form.get(key) ?? "").trim();
    if ((required && !value) || value.length > max)
      throw new IngredientError("Check the " + key.replaceAll("_", " ") + " field.");
    return value;
  }
  function target(form: FormData, key: string) {
    const value = field(form, key, 16);
    if (!value) return null;
    if (!isDecimal(value, 9, 6))
      throw new IngredientError("Use nonnegative stock targets with up to six decimal places.");
    return value;
  }
  function details(form: FormData) {
    const name = field(form, "name", 120, true).replace(/\s+/g, " ");
    const category = field(form, "category", 60, true);
    const description = field(form, "description", 1000);
    const storage = field(form, "storage_guidance", 500);
    const allergens = [
      ...new Set(
        field(form, "allergens", 500)
          .split(",")
          .map((x) => x.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];
    const verified = form.get("verified") === "yes";
    const preferred = field(form, "preferred_unit", 30, true);
    if (!Object.hasOwn(UNIT_FACTORS, preferred))
      throw new IngredientError("Choose a supported unit.");
    return { name, category, description, storage, allergens, verified, preferred };
  }

  async function checkArchive(c: PoolClient, id: string) {
    // Lock the stock rows while checking so a simultaneous movement cannot leave hidden stock.
    const balances = await c.query(
      "SELECT quantity>0 AS stocked FROM inventory_balances WHERE ingredient_id=$1 AND location_id=$2 FOR UPDATE",
      [id, locationId],
    );
    if (balances.rows.some((b) => b.stocked))
      throw new IngredientError("Resolve remaining stock in the stock location before archiving.");
    // The ingredient row is locked FOR UPDATE. Recipe saves take a conflicting share lock.
    const dependency = await c.query(
      `SELECT reference FROM recipe_cards WHERE NOT archived
       AND body->'lines' @> jsonb_build_array(jsonb_build_object('ingredientId', $1::text))
       ORDER BY reference LIMIT 1`,
      [id],
    );
    if (dependency.rows.length)
      throw new IngredientError(
        `Remove this ingredient from recipe ${dependency.rows[0]!.reference} or archive the recipe first.`,
      );
    const open = await c.query(
      `SELECT 1 FROM purchase_order_items li JOIN purchase_orders p ON p.id=li.purchase_order_id
 WHERE li.ingredient_id=$1 AND p.status IN ('draft','submitted','partially_received')
 UNION ALL SELECT 1 FROM inventory_count_sessions s WHERE s.status='open' AND (
 EXISTS(SELECT 1 FROM inventory_count_scans sc WHERE sc.session_id=s.id AND sc.ingredient_id=$1 AND sc.reversed_at IS NULL)
 OR EXISTS(SELECT 1 FROM inventory_count_manual m WHERE m.session_id=s.id AND m.ingredient_id=$1)) LIMIT 1`,
      [id],
    );
    if (open.rowCount)
      throw new IngredientError("Finish the open order or physical count before archiving.");
  }

  async function write(c: PoolClient, form: FormData, actor: string) {
    const intent = form.get("intent");
    const create = intent === "create";
    const id = create ? randomUUID() : field(form, "id", 200, true);
    const existing = create
      ? null
      : (await c.query("SELECT * FROM ingredient_catalog WHERE id=$1 FOR UPDATE", [id])).rows[0];
    if (!create && (!existing || existing.revision !== Number(form.get("revision"))))
      throw new IngredientError("This ingredient changed. Reload before saving.");
    if (intent === "archive" || intent === "restore") {
      const archive = intent === "archive";
      if (existing!.archived === archive) throw new IngredientError("Reload the ingredient list.");
      if (archive) await checkArchive(c, id);
      await c.query(
        "UPDATE ingredient_catalog SET archived=$2,revision=revision+1,updated_by=$3,updated_at=now() WHERE id=$1",
        [id, archive, actor],
      );
      return id;
    }
    if (!create && (intent !== "edit" || existing!.archived))
      throw new IngredientError("Choose an active ingredient.");
    const d = details(form);
    const { dimension, factor } = unitDefinition(d.preferred);
    const base = dimension === "mass" ? "g" : dimension === "volume" ? "L" : "each";
    const attributes = [
      id,
      d.name,
      d.category,
      d.description,
      d.storage,
      d.allergens,
      d.verified,
      d.preferred,
      actor,
    ];
    if (create) {
      const packageUnit = dimension === "count" && d.preferred !== "each" ? d.preferred : null;
      await c.query(
        `INSERT INTO ingredient_catalog(id,name,category,description,storage_guidance,allergens,allergens_verified,preferred_unit,updated_by,unit,unit_dimension,package_unit)
 VALUES($1,$2,$3,$4,$5,$6::text[],$7,$8,$9,$10,$11,$12)`,
        [...attributes, base, dimension, packageUnit],
      );
      const seeded = await c.query(
        "INSERT INTO inventory_balances(ingredient_id,location_id) SELECT $1,id FROM locations WHERE id=$2 AND active",
        [id, locationId],
      );
      if (seeded.rowCount !== 1) throw new IngredientError("Stock location unavailable.");
    } else {
      try {
        assertCompatible(
          d.preferred,
          existing!.unit,
          existing!.preferred_unit,
          existing!.package_unit,
        );
      } catch {
        throw new IngredientError("Choose a unit compatible with this ingredient.");
      }
      await c.query(
        `UPDATE ingredient_catalog SET name=$2,category=$3,description=$4,storage_guidance=$5,
 allergens=$6::text[],allergens_verified=$7,preferred_unit=$8,updated_by=$9,updated_at=now(),revision=revision+1 WHERE id=$1`,
        attributes,
      );
    }
    // Targets are opt-in on edits. A preferred-unit change alone must never rescale them.
    if (create || form.get("replace_targets") === "yes") {
      const par = target(form, "par"),
        reorder = target(form, "reorder");
      if (par !== null && reorder !== null && Number(reorder) > Number(par))
        throw new IngredientError("Reorder point cannot exceed par.");
      await c.query(
        "UPDATE ingredient_catalog SET par_level=$2::numeric*$4::numeric,reorder_point=$3::numeric*$4::numeric WHERE id=$1",
        [id, par, reorder, factor],
      );
    }
    return id;
  }
  async function saveIngredient(form: FormData, actor: string) {
    try {
      return await withTransaction(db, async (c) => {
        await requireActiveOwner(
          c,
          actor,
          () => new IngredientError("An active owner is required."),
        );
        return write(c, form, actor);
      });
    } catch (error) {
      if ((error as { constraint?: string }).constraint === "ingredient_unique_name")
        throw new IngredientError("That name is already in use. Check archived ingredients too.");
      throw error;
    }
  }

  return { listIngredients, saveIngredient };
}
