import type { Session } from "./db/index.ts";

type Columns = true | readonly string[];
type Access = { read?: Columns; insert?: Columns; update?: Columns; remove?: true };
const edit = { insert: true, update: true } as const;
const append = { insert: true } as const;

// Independent expectations for the effective runtime grants, including grants through PUBLIC.
// A missing read list means SELECT on every column. No mutation is implied by default.
const access: Record<string, Access> = {
  "public.culina_schema_migrations": {},
  "public.manager_accounts": { update: ["created_at"] },
  "public.culina_stock_location": { update: ["singleton"] },
  "public.locations": {},
  "public.ingredient_catalog": edit,
  "public.inventory_balances": edit,
  "public.inventory_transactions": append,
  "public.barcode_packages": edit,
  "public.inventory_count_sessions": edit,
  "public.inventory_count_scans": edit,
  "public.inventory_count_manual": edit,
  "public.inventory_count_applied": append,
  "public.suppliers": edit,
  "public.supplier_ingredients": edit,
  "public.ingredient_supplier_preferences": { ...edit, remove: true },
  "public.purchase_orders": edit,
  "public.purchase_order_items": { ...edit, remove: true },
  "public.purchase_order_events": append,
  "public.purchase_receipts": append,
  "public.purchase_receipt_items": append,
  "public.active_purchase_receipts": {},
  "public.recipe_cards": edit,
  "operations.culina_modules": {},
  "operations.listings": edit,
  "operations.ingredient_prices": append,
  "operations.production": edit,
  "culina_config.neon_accounts": {},
  "culina_config.schema_migrations": {},
  "culina_config.business_settings": { update: ["revision"] },
  "culina_config.module_activation": { update: ["enabled", "revision"] },
  "culina_config.access_audit": { read: ["revision"] },
  "culina_config.configuration_audit": {
    read: ["revision", "snapshot", "onboarding_step"],
    insert: ["revision", "actor", "snapshot", "onboarding_step"],
  },
  "culina_config.brand_assets": { ...append, remove: true },
};

const setup: Record<string, Access> = {
  "culina_setup.installation": {
    read: ["id", "stage", "database_name", "runtime_login", "owner_pending", "claim_id"],
  },
  "culina_setup.schema_migrations": { read: [] },
  "culina_setup.owner_claims": { read: [] },
};

function allows(grant: Columns | undefined, column: string) {
  return grant === true || (grant?.includes(column) ?? false);
}

/** Check lock-only columns, privileged records and operational grants without attempting writes. */
export async function runtimeAccess(
  session: Pick<Session, "query">,
  { managed = false, beforeGrants = false } = {},
) {
  const policy = managed ? { ...access, ...setup } : access;
  // Before granting, reject excess privileges even on a partially installed schema.
  // Final verification also requires every expected relation and privilege.
  const matches = (actual: unknown, expected: boolean) =>
    actual === expected || (beforeGrants && actual === false);
  const { rows } = await session.query(
    `SELECT n.nspname || '.' || c.relname AS relation, a.attname AS field,
        has_column_privilege(c.oid,a.attnum,'SELECT') AS readable,
        has_column_privilege(c.oid,a.attnum,'INSERT') AS insertable,
        has_column_privilege(c.oid,a.attnum,'UPDATE') AS editable,
        has_table_privilege(c.oid,'DELETE') AS removable,
        has_table_privilege(c.oid,'TRUNCATE,TRIGGER') OR
          has_column_privilege(c.oid,a.attnum,'REFERENCES') AS unsafe
     FROM pg_catalog.pg_class c
     JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
     JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
     WHERE a.attnum>0 AND NOT a.attisdropped AND c.relkind IN ('r','v')
       AND n.nspname || '.' || c.relname = ANY($1::text[])`,
    [Object.keys(policy)],
  );
  const seen = new Set<string>();
  for (const row of rows) {
    if (typeof row.relation !== "string" || typeof row.field !== "string") return false;
    const expected = policy[row.relation];
    if (
      !expected ||
      row.unsafe !== false ||
      !matches(row.readable, allows(expected.read ?? true, row.field)) ||
      !matches(row.insertable, allows(expected.insert, row.field)) ||
      !matches(row.editable, allows(expected.update, row.field)) ||
      !matches(row.removable, expected.remove ?? false)
    )
      return false;
    seen.add(row.relation);
  }
  if (!beforeGrants && seen.size !== Object.keys(policy).length) return false;
  if (!beforeGrants) {
    const procedure = await session.query(
      "SELECT has_function_privilege('culina_config.change_access(text,text,text,boolean,integer,boolean)', 'EXECUTE') AS allowed",
    );
    if (procedure.rows[0]?.allowed !== true) return false;
    const add = await session.query(
      "SELECT has_function_privilege('culina_config.add_neon_member(text,uuid,text,integer)', 'EXECUTE') AS allowed",
    );
    if (add.rows[0]?.allowed !== true) return false;
    if (managed) {
      const claim = await session.query(
        "SELECT has_function_privilege('culina_setup.accept_owner(uuid,uuid,text)', 'EXECUTE') AS allowed",
      );
      if (claim.rows[0]?.allowed !== false) return false;
    }
  }
  // PostgreSQL may reorder WHERE predicates. Guard the sequence-only function
  // inside CASE so it cannot be evaluated for an ordinary table or index.
  const result = await session.query(
    `SELECT NOT EXISTS (
        SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON c.relnamespace=n.oid
        WHERE n.nspname IN ('public','operations')
          AND CASE WHEN c.relkind='S' THEN
            has_sequence_privilege(c.oid,'UPDATE') OR
            (NOT $1::boolean AND (NOT has_sequence_privilege(c.oid,'USAGE')
              OR NOT has_sequence_privilege(c.oid,'SELECT')))
          ELSE false END
      ) AS permitted`,
    [beforeGrants],
  );
  return result.rows[0]?.permitted === true;
}
