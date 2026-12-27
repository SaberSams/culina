import { withTransaction, requireActiveOwner, requireStockLocation } from "./transaction.js";
import { randomUUID } from "node:crypto";
import { assertCompatible } from "@sabersams/culina-core/units";
import { assertInventoryQuantity } from "./inventory-validation.js";
import type { KitchenSettings, PoolClient } from "./driver.js";
/** Records package snapshots and loose stock, then applies reviewed counts atomically. */

export type ProductBarcode = {
  barcode: string;
  ingredient_id: string;
  ingredient_name: string;
  name: string;
  package_quantity: string;
  package_unit: string;
  active: boolean;
};
export type CountIngredient = {
  id: string;
  name: string;
  unit: string;
  preferred_unit: string;
  package_unit: string | null;
};

export type CountSession = {
  shift_close: boolean;
  id: string;
  location_id: string;
  location_name: string;
  status: string;
  created_at: string;
  completed_at: string | null;
  notes: string;
  actor_id: string;
};
export type ScanRow = {
  id: string;
  barcode: string;
  ingredient_id: string;
  ingredient_name: string;
  package_quantity: string;
  package_unit: string;
  quantity_base: string;
  scanned_at: string;
  reversed_at: string | null;
};
export type ManualRow = {
  ingredient_id: string;
  entered_quantity: string;
  entered_unit: string;
  quantity_base: string;
};
export type CountTotal = {
  ingredient_id: string;
  ingredient_name: string;
  unit: string;
  preferred_unit: string;
  total_base: string;
  containers: number;
  has_manual: boolean;
  current_base: string | null;
};
export type CountDetail = {
  session: CountSession;
  scans: ScanRow[];
  manual: ManualRow[];
  totals: CountTotal[];
};

export function createBarcodeCounts({ db, locationId, countPolicy = "shift" }: KitchenSettings) {
  // Hold the actor and primary-location locks until the mutation commits.
  async function authorize(c: PoolClient, actor: string) {
    const denied = () => new Error("Owner is not active or invalid stock location.");
    await requireActiveOwner(c, actor, denied);
    await requireStockLocation(c, locationId, denied);
  }

  async function lockOpenSession(c: PoolClient, id: string, actor: string, message: string) {
    const session = await c.query(
      "SELECT status,actor_id,location_id,shift_close FROM inventory_count_sessions WHERE id=$1::uuid AND location_id=$2 FOR UPDATE",
      [id, locationId],
    );
    if (
      session.rowCount !== 1 ||
      session.rows[0]!.status !== "open" ||
      session.rows[0]!.actor_id !== actor
    )
      throw new Error(message);
    return session.rows[0]!;
  }

  async function barcodeCatalog(): Promise<{
    products: ProductBarcode[];
    ingredients: CountIngredient[];
  }> {
    const q = db.sql();
    const [products, ingredients] = await q.transaction([
      q`SELECT b.barcode,b.ingredient_id,i.name AS ingredient_name,b.name,b.package_quantity::text,b.package_unit,b.active
   FROM barcode_packages b JOIN ingredient_catalog i ON i.id=b.ingredient_id WHERE NOT i.archived ORDER BY b.active DESC,i.name,b.name`,
      q`SELECT id,name,unit,preferred_unit,package_unit FROM ingredient_catalog WHERE NOT archived ORDER BY name`,
    ]);
    return {
      products: products as ProductBarcode[],
      ingredients: ingredients as CountIngredient[],
    };
  }
  async function listCountSessions(): Promise<CountSession[]> {
    const q = db.sql();
    return (await q`SELECT s.id::text,s.shift_close,s.location_id,l.name AS location_name,s.status,s.created_at::text,s.completed_at::text,s.notes,s.actor_id
 FROM inventory_count_sessions s JOIN locations l ON l.id=s.location_id ORDER BY (s.status='open') DESC,s.created_at DESC LIMIT 50`) as CountSession[];
  }
  async function readCountSession(id: string): Promise<CountDetail | null> {
    const q = db.sql();
    const [sessions, scans, manual, totals] = await q.transaction([
      q`SELECT s.id::text,s.shift_close,s.location_id,l.name AS location_name,s.status,s.created_at::text,s.completed_at::text,s.notes,s.actor_id
   FROM inventory_count_sessions s JOIN locations l ON l.id=s.location_id WHERE s.id=${id}::uuid`,
      q`SELECT sc.id::text,sc.barcode,sc.ingredient_id,i.name AS ingredient_name,sc.package_quantity::text,
    sc.package_unit,sc.quantity_base::text,sc.scanned_at::text,sc.reversed_at::text
    FROM inventory_count_scans sc JOIN ingredient_catalog i ON i.id=sc.ingredient_id
    WHERE sc.session_id=${id}::uuid ORDER BY sc.scanned_at DESC,sc.id DESC LIMIT 1000`,
      q`SELECT ingredient_id,entered_quantity::text,entered_unit,quantity_base::text
     FROM inventory_count_manual WHERE session_id=${id}::uuid`,
      q`WITH scans AS (
      SELECT ingredient_id,SUM(quantity_base) AS total,COUNT(*)::integer AS containers
      FROM inventory_count_scans WHERE session_id=${id}::uuid AND reversed_at IS NULL GROUP BY ingredient_id
    ), manual AS (
      SELECT * FROM inventory_count_manual WHERE session_id=${id}::uuid
    ), counted AS (
      SELECT COALESCE(sc.ingredient_id,m.ingredient_id) AS ingredient_id,
        COALESCE(sc.total,0)+COALESCE(m.quantity_base,0) AS total_base,
        COALESCE(sc.containers,0) AS containers,
        m.ingredient_id IS NOT NULL AS has_manual
      FROM scans sc FULL JOIN manual m USING(ingredient_id)
    )
    SELECT c.ingredient_id,i.name AS ingredient_name,i.unit,i.preferred_unit,
       c.total_base::text,c.containers,c.has_manual,CASE WHEN applied.session_id IS NULL THEN b.quantity::text ELSE applied.quantity_before::text END AS current_base
    FROM counted c JOIN ingredient_catalog i ON i.id=c.ingredient_id
    LEFT JOIN inventory_balances b ON b.ingredient_id=c.ingredient_id
     AND b.location_id=(SELECT location_id FROM inventory_count_sessions WHERE id=${id}::uuid)
    LEFT JOIN inventory_count_applied applied ON applied.ingredient_id=c.ingredient_id AND applied.session_id=${id}::uuid
    ORDER BY i.name`,
    ]);
    if (!sessions.length) return null;
    return {
      session: sessions[0] as CountSession,
      scans: scans as ScanRow[],
      manual: manual as ManualRow[],
      totals: totals as CountTotal[],
    };
  }

  async function createCountSession(
    actor: string,

    notes: string,
  ): Promise<string> {
    if (notes.length > 500) throw new Error("Notes must be 500 characters or fewer.");
    const q = db.sql();
    const id = randomUUID();
    const rows =
      await q`INSERT INTO inventory_count_sessions(id,location_id,actor_id,notes,shift_close)
 SELECT ${id}::uuid,l.id,a.github_id,${notes},${countPolicy === "shift"}
 FROM locations l JOIN culina_stock_location stock ON stock.location_id=l.id CROSS JOIN manager_accounts a
 WHERE l.id=${locationId} AND l.active AND a.github_id=${actor} AND a.active AND a.role='owner'
 FOR SHARE OF a,stock
 ON CONFLICT (actor_id) WHERE shift_close AND status='open' DO NOTHING RETURNING id`;
    if (rows.length !== 1)
      throw new Error("Check the active owner and resume any open shift count.");
    return id;
  }

  async function registerBarcode(
    pkg: {
      barcode: string;
      ingredient_id: string;
      name: string;
      package_quantity: string;
      package_unit: string;
    },
    actor: string,
  ) {
    assertInventoryQuantity(pkg.package_quantity, false);
    return withTransaction(db, async (c) => {
      await authorize(c, actor);
      const i = await c.query(
        "SELECT unit,preferred_unit,package_unit FROM ingredient_catalog WHERE id=$1 AND NOT archived FOR SHARE",
        [pkg.ingredient_id],
      );
      if (i.rowCount !== 1) throw new Error("Ingredient not found.");
      assertCompatible(
        pkg.package_unit,
        i.rows[0]!.unit,
        i.rows[0]!.preferred_unit,
        i.rows[0]!.package_unit,
      );
      await c.query(
        `INSERT INTO barcode_packages(barcode,ingredient_id,name,package_quantity,package_unit)
    VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT(barcode) DO UPDATE SET ingredient_id=EXCLUDED.ingredient_id,
      name=EXCLUDED.name,package_quantity=EXCLUDED.package_quantity,package_unit=EXCLUDED.package_unit,
      active=true,updated_at=now()`,
        [pkg.barcode, pkg.ingredient_id, pkg.name, pkg.package_quantity, pkg.package_unit],
      );
    });
  }
  async function setBarcodeActive(code: string, active: boolean, actor: string) {
    const q = db.sql();
    const rows = await q`UPDATE barcode_packages SET active=${active},updated_at=now()
 WHERE barcode=${code} AND ingredient_id IN (SELECT id FROM ingredient_catalog WHERE NOT archived) AND EXISTS(SELECT 1 FROM manager_accounts a CROSS JOIN culina_stock_location l WHERE a.github_id=${actor} AND a.role='owner' AND a.active AND l.location_id=${locationId} FOR SHARE OF a,l)
 RETURNING barcode`;
    if (rows.length !== 1) throw new Error("Barcode not found.");
  }

  async function scanContainer(
    sessionId: string,
    scanId: string,
    barcode: string,
    actor: string,
  ): Promise<{ name: string; quantity: string; unit: string; duplicate: boolean }> {
    return withTransaction(db, async (c) => {
      await authorize(c, actor);
      await lockOpenSession(
        c,
        sessionId,
        actor,
        "This counting session is closed or belongs to another owner.",
      );
      // A retry at the session limit must still resolve to the original saved scan.
      const prior = await c.query(
        "SELECT session_id=$2::uuid AND barcode=$3 AS matches,package_quantity::text,package_unit FROM inventory_count_scans WHERE id=$1::uuid",
        [scanId, sessionId, barcode],
      );
      if (prior.rowCount) {
        const row = prior.rows[0]!;
        if (!row.matches) throw new Error("Scan identifier conflict.");
        return {
          name: barcode,
          quantity: row.package_quantity,
          unit: row.package_unit,
          duplicate: true,
        };
      }
      const product = await c.query(
        `SELECT b.barcode,b.name,b.package_quantity::text,b.package_unit,b.ingredient_id,
     i.unit,i.preferred_unit,i.package_unit AS original_package_unit
     FROM barcode_packages b JOIN ingredient_catalog i ON i.id=b.ingredient_id
     WHERE b.barcode=$1 AND b.active AND NOT i.archived FOR SHARE OF i`,
        [barcode],
      );
      if (product.rowCount !== 1)
        throw new Error("Unknown barcode. Register this container before scanning.");
      const b = product.rows[0]!;
      assertInventoryQuantity(b.package_quantity, false);
      const factor = assertCompatible(
        b.package_unit,
        b.unit,
        b.preferred_unit,
        b.original_package_unit,
      );
      const scanCount = await c.query(
        "SELECT COUNT(*)::integer AS n FROM inventory_count_scans WHERE session_id=$1::uuid",
        [sessionId],
      );
      if (scanCount.rows[0]!.n >= 1000)
        throw new Error(
          "Scan limit reached. Enter the remaining contents as additional loose stock.",
        );
      const inserted = await c.query(
        `INSERT INTO inventory_count_scans
    (id,session_id,barcode,ingredient_id,package_quantity,package_unit,quantity_base)
    VALUES ($1::uuid,$2::uuid,$3,$4,$5,$6,$5::numeric*$7::numeric)
    ON CONFLICT (id) DO NOTHING RETURNING id`,
        [scanId, sessionId, barcode, b.ingredient_id, b.package_quantity, b.package_unit, factor],
      );
      if (inserted.rowCount !== 1) throw new Error("Scan identifier conflict.");
      return {
        name: b.name,
        quantity: String(b.package_quantity),
        unit: b.package_unit,
        duplicate: false,
      };
    });
  }
  async function undoScan(sessionId: string, scanId: string, actor: string) {
    return withTransaction(db, async (c) => {
      await authorize(c, actor);
      await lockOpenSession(c, sessionId, actor, "Cannot modify a closed count.");
      const scan = await c.query(
        "UPDATE inventory_count_scans SET reversed_at=now() WHERE session_id=$1::uuid AND id=$2::uuid AND reversed_at IS NULL RETURNING id",
        [sessionId, scanId],
      );
      if (scan.rowCount !== 1) throw new Error("Scan already undone or missing.");
    });
  }
  async function saveLooseCount(
    sessionId: string,
    ingredientId: string,
    quantity: string,
    unit: string,
    actor: string,
  ) {
    assertInventoryQuantity(quantity, true);
    return withTransaction(db, async (c) => {
      await authorize(c, actor);
      await lockOpenSession(c, sessionId, actor, "Cannot modify a closed count.");
      const i = await c.query(
        "SELECT unit,preferred_unit,package_unit FROM ingredient_catalog WHERE id=$1 AND NOT archived FOR SHARE",
        [ingredientId],
      );
      if (i.rowCount !== 1) throw new Error("Ingredient not found.");
      const factor = assertCompatible(
        unit,
        i.rows[0]!.unit,
        i.rows[0]!.preferred_unit,
        i.rows[0]!.package_unit,
      );
      await c.query(
        `INSERT INTO inventory_count_manual(session_id,ingredient_id,entered_quantity,entered_unit,quantity_base)
    VALUES($1::uuid,$2,$3::numeric,$4,$3::numeric*$5::numeric)
    ON CONFLICT(session_id,ingredient_id) DO UPDATE SET
    entered_quantity=EXCLUDED.entered_quantity,entered_unit=EXCLUDED.entered_unit,
    quantity_base=EXCLUDED.quantity_base,updated_at=now()`,
        [sessionId, ingredientId, quantity, unit, factor],
      );
    });
  }
  async function closeCount(
    sessionId: string,
    actor: string,
    mode: "complete" | "cancel",
  ): Promise<number> {
    if (mode !== "complete" && mode !== "cancel") throw new Error("Invalid count action.");
    return withTransaction(db, async (c) => {
      await authorize(c, actor);
      const session = await lockOpenSession(
        c,
        sessionId,
        actor,
        "Session is not open or does not belong to this owner.",
      );
      if (mode === "cancel") {
        await c.query(
          "UPDATE inventory_count_sessions SET status='cancelled',completed_at=now(),opening_revisions=NULL WHERE id=$1::uuid",
          [sessionId],
        );
        return 0;
      }
      const totals = await c.query(
        `WITH scans AS (
       SELECT ingredient_id,SUM(quantity_base) AS total FROM inventory_count_scans
       WHERE session_id=$1::uuid AND reversed_at IS NULL GROUP BY ingredient_id
      ), manual AS (SELECT * FROM inventory_count_manual WHERE session_id=$1::uuid), counted AS (
       SELECT COALESCE(sc.ingredient_id,m.ingredient_id) AS ingredient_id,
        COALESCE(sc.total,0)+COALESCE(m.quantity_base,0) AS total
       FROM scans sc FULL JOIN manual m ON m.ingredient_id=sc.ingredient_id
      ) SELECT ingredient_id,total::text FROM counted ORDER BY ingredient_id`,
        [sessionId],
      );
      if (!totals.rowCount) throw new Error("No containers or manual counts recorded.");
      const ids = totals.rows.map((x) => x.ingredient_id);
      // Never infer zero from a missed scan. Check coverage again while holding the session lock.
      if (session.shift_close) {
        const missing = await c.query(
          "SELECT name FROM ingredient_catalog WHERE NOT archived AND NOT (id=ANY($1::text[])) ORDER BY name",
          [ids],
        );
        if (missing.rowCount)
          throw new Error(
            "Count all remaining ingredients or enter zero for empty stock. Still missing: " +
              missing.rows.map((r) => r.name).join(", "),
          );
      }
      // Compare the locked row with its opening revision. Missing revisions (including
      // sessions predating migration 003) cannot prove that the count is still current.
      const balances = await c.query(
        `SELECT b.ingredient_id,b.quantity::text,
     (s.opening_revisions->>b.ingredient_id) IS DISTINCT FROM b.revision::text AS stale
    FROM inventory_balances b JOIN inventory_count_sessions s ON s.location_id=b.location_id
    WHERE s.id=$1::uuid AND b.ingredient_id=ANY($2::text[])
    ORDER BY b.ingredient_id FOR UPDATE OF b`,
        [sessionId, ids],
      );
      if (balances.rowCount !== totals.rowCount)
        throw new Error("Some inventory rows are missing.");
      if (balances.rows.some((x) => x.stale))
        throw new Error(
          "Inventory changed since this count started. Cancel this session and recount to avoid overwriting newer movements.",
        );
      const existing = new Map(balances.rows.map((x) => [x.ingredient_id, x.quantity]));
      for (const item of totals.rows) {
        const before = existing.get(item.ingredient_id);
        await c.query(
          "UPDATE inventory_balances SET quantity=$1::numeric,updated_at=now() WHERE ingredient_id=$2 AND location_id=$3",
          [item.total, item.ingredient_id, session.location_id],
        );
        await c.query(
          `INSERT INTO inventory_transactions
     (ingredient_id,location_id,actor_id,kind,quantity_delta,quantity_after,quantity_before,
      reason,operation_id,entered_quantity,entered_unit)
     SELECT $1,$2,$3,'count',$4::numeric-COALESCE($5::numeric,0),$4::numeric,$5::numeric,$6,$7::uuid,$4::numeric,i.unit
     FROM ingredient_catalog i WHERE i.id=$1`,
          [
            item.ingredient_id,
            session.location_id,
            actor,
            item.total,
            before,
            (session.shift_close ? "End-of-shift count " : "Physical count ") + sessionId,
            randomUUID(),
          ],
        );
        await c.query(
          `INSERT INTO inventory_count_applied
     (session_id,ingredient_id,quantity_before,quantity_after)
     VALUES($1::uuid,$2,$3::numeric,$4::numeric)`,
          [sessionId, item.ingredient_id, before, item.total],
        );
      }
      await c.query(
        "UPDATE inventory_count_sessions SET status='completed',completed_at=now(),opening_revisions=NULL WHERE id=$1::uuid",
        [sessionId],
      );
      return totals.rowCount;
    });
  }

  return {
    barcodeCatalog,
    listCountSessions,
    readCountSession,
    createCountSession,
    registerBarcode,
    setBarcodeActive,
    scanContainer,
    undoScan,
    saveLooseCount,
    closeCount,
  };
}
