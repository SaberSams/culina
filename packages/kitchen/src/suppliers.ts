import { assertCompatible } from "@sabersams/culina-core/units";
import type { KitchenSettings } from "./driver.js";
/** Loads suppliers, catalog links and preferred sources for the supplier directory. */
export type Supplier = {
  id: string;
  name: string;
  contact_name: string;
  email: string;
  phone: string;
  website: string;
  delivery_notes: string;
  notes: string;
  active: boolean;
  created_at: string;
  updated_at: string;
};
export type SupplierCatalogItem = {
  id: string;
  name: string;
  unit: string;
  preferred_supplier_id: string | null;
  preferred_supplier_name: string | null;
};
export function createSuppliers({ db }: KitchenSettings) {
  async function supplierDirectory(): Promise<{
    suppliers: Supplier[];
    ingredients: SupplierCatalogItem[];
  }> {
    const sql = db.sql();
    const [suppliers, ingredients] = await sql.transaction([
      sql`SELECT id::text,name,contact_name,email,phone,website,delivery_notes,notes,active,created_at::text,updated_at::text FROM suppliers ORDER BY active DESC,lower(name)`,
      sql`SELECT i.id,i.name,i.preferred_unit AS unit,p.supplier_id::text AS preferred_supplier_id,s.name AS preferred_supplier_name
  FROM ingredient_catalog i LEFT JOIN ingredient_supplier_preferences p ON p.ingredient_id=i.id
  LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE NOT i.archived ORDER BY i.name`,
    ]);
    return {
      suppliers: suppliers as Supplier[],
      ingredients: ingredients as SupplierCatalogItem[],
    };
  }

  // Authorization is repeated inside the mutation in case the account was revoked after render.
  async function upsertSupplier(
    actor: string,
    id: string,
    values: Pick<
      Supplier,
      "name" | "contact_name" | "email" | "phone" | "website" | "delivery_notes" | "notes"
    >,
  ) {
    const sql = db.sql();
    return sql`INSERT INTO suppliers(id,name,contact_name,email,phone,website,delivery_notes,notes)
   SELECT ${id}::uuid,${values.name},${values.contact_name},${values.email},${values.phone},${values.website},${values.delivery_notes},${values.notes} WHERE EXISTS (SELECT 1 FROM manager_accounts WHERE github_id=${actor} AND active AND role='owner' FOR SHARE)
   ON CONFLICT (id) DO UPDATE SET
   name=EXCLUDED.name,contact_name=EXCLUDED.contact_name,email=EXCLUDED.email,
   phone=EXCLUDED.phone,website=EXCLUDED.website,delivery_notes=EXCLUDED.delivery_notes,
   notes=EXCLUDED.notes,updated_at=now() RETURNING id`;
  }
  async function activateSupplier(actor: string, id: string, active: boolean) {
    const sql = db.sql();
    return sql`UPDATE suppliers SET active=${active},updated_at=now() WHERE EXISTS (SELECT 1 FROM manager_accounts WHERE github_id=${actor} AND active AND role='owner' FOR SHARE) AND id=${id}::uuid RETURNING id`;
  }
  async function linkSupplier(actor: string, supplier: string, ingredient: string, sku: string) {
    const sql = db.sql();
    return sql`INSERT INTO supplier_ingredients(supplier_id,ingredient_id,supplier_sku)
   SELECT s.id,i.id,${sku} FROM suppliers s CROSS JOIN ingredient_catalog i
   WHERE EXISTS (SELECT 1 FROM manager_accounts WHERE github_id=${actor} AND active AND role='owner' FOR SHARE) AND s.id=${supplier}::uuid AND s.active AND NOT i.archived AND i.id=${ingredient}
   ON CONFLICT(supplier_id,ingredient_id) DO UPDATE SET supplier_sku=EXCLUDED.supplier_sku
   RETURNING ingredient_id`;
  }
  async function clearPreferredSupplier(actor: string, ingredient: string) {
    const sql = db.sql();
    return sql`DELETE FROM ingredient_supplier_preferences WHERE EXISTS (SELECT 1 FROM manager_accounts WHERE github_id=${actor} AND active AND role='owner' FOR SHARE) AND ingredient_id=${ingredient} AND ingredient_id IN (SELECT id FROM ingredient_catalog WHERE NOT archived) RETURNING ingredient_id`;
  }
  async function preferSupplier(actor: string, ingredient: string, id: string) {
    const sql = db.sql();
    return sql`INSERT INTO ingredient_supplier_preferences(ingredient_id,supplier_id)
   SELECT si.ingredient_id,si.supplier_id FROM supplier_ingredients si
   JOIN suppliers s ON s.id=si.supplier_id
   WHERE EXISTS (SELECT 1 FROM manager_accounts WHERE github_id=${actor} AND active AND role='owner' FOR SHARE) AND si.ingredient_id=${ingredient} AND si.ingredient_id IN (SELECT id FROM ingredient_catalog WHERE NOT archived) AND si.supplier_id=${id}::uuid AND s.active
   ON CONFLICT(ingredient_id) DO UPDATE SET supplier_id=EXCLUDED.supplier_id
   RETURNING ingredient_id`;
  }
  // Optimistic revision checks keep simultaneous edits from overwriting the display unit.
  async function updatePreferredUnit(actor: string, ingredient: string, preferred: string) {
    const sql = db.sql();
    const catalog =
      await sql`SELECT revision,unit,preferred_unit,package_unit FROM ingredient_catalog WHERE id=${ingredient}`;
    if (catalog.length !== 1) throw new Error("Ingredient not found.");
    assertCompatible(
      preferred,
      String(catalog[0]!.unit),
      String(catalog[0]!.preferred_unit),
      catalog[0]!.package_unit ? String(catalog[0]!.package_unit) : null,
    );
    const result =
      await sql`UPDATE ingredient_catalog SET preferred_unit=${preferred},revision=revision+1,updated_at=now(),updated_by=${actor} WHERE id=${ingredient} AND revision=${catalog[0]!.revision} AND NOT archived AND EXISTS(SELECT 1 FROM manager_accounts WHERE github_id=${actor} AND role='owner' AND active FOR SHARE) RETURNING id`;
    if (result.length !== 1) throw new Error("Update did not complete");
  }
  return {
    supplierDirectory,
    updatePreferredUnit,
    upsertSupplier,
    activateSupplier,
    linkSupplier,
    clearPreferredSupplier,
    preferSupplier,
  };
}
