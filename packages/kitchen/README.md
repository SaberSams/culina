# Culina kitchen

Use createKitchen in a trusted Node.js server after provisioning an isolated Culina database. Supply its locationId and recipe categories with distinct initial letters. Keep the default recipeLock (1129663561) for the neutral schema, matching its numbering trigger. Legacy installations must preserve their existing coordinated lock through any reviewed migration. Changing historical prefixes requires a separate migration.

Each application provides a lazy parameterized SQL tag with query and transactional batch methods, and a pool factory returning a new pool per write. Use the same business database for both. The adapter owns driver configuration. The workflows own transaction boundaries, release and pool shutdown. Multi-statement writes lease one client at READ COMMITTED, lock the active owner before writing, and roll back on rejection. The SQL tag must supply lazy parameterized queries, `query(text, values)`, and `transaction(queries)` that runs a batch. The pool client must return both rows and rowCount. The adapter must support `release(true)` to discard an unsafe client and must return a fresh pool per write. The pool is ended even when connection acquisition fails. See the synthetic fixtures in [tests/kitchen.test.mjs](https://github.com/SaberSams/culina/blob/main/tests/kitchen.test.mjs) for a complete adapter example.

Authorize every call on the server, including reads and photo downloads. Obtain actor IDs from verified active owners only. The factory does not authenticate requests. Never expose SQL methods or private cards to public clients.

Browser-safe subpaths are cards (allergen review and labels), recipe-scale (batch previews) and scan-queue (ordered retries). Pending ingredients require review. No allergen or dietary claims are approved automatically. The integrating application supplies authorized callbacks, category settings and seed data; reusable UI is available separately.

## Retrying inventory movements

Generate one UUID per intended stock movement before the first submission. Keep it in the form or pending request and pass it as `operation` to `recordMovement` on every retry. Use a fresh UUID for a new movement, even if its details are identical. The server must still supply the authenticated owner.

Within one database, a retry with the same owner, location, ingredient, kind, numeric quantity, entered unit and reason succeeds without changing the balance or history. Conflicting details or multiple historical rows for the UUID require review. Failed transactions leave the UUID available for retry.

Upgrade all writers together when introducing retry protection. This uses the existing ledger and transaction-scoped PostgreSQL locks through the pool adapter. Rolling back to the previous kitchen package removes retry protection. Check history before resubmitting pending requests during a mixed-version rollout or rollback.

## Order destinations and ingredient archives

Use `kitchen.validateOrder(raw)` before writing a draft. It fills an omitted destination from the configured stock location and rejects mismatches. The standalone `validateOrder(raw, locationId)` helper accepts the same trusted setting. With one argument it requires an explicit destination and checks syntax only. Database writes revalidate the draft and check the configured location. Receipt quantities and explicit unit prices are validated again at the write boundary (no non-finite values or precision loss).

An active recipe blocks archiving any ingredient it uses. Replace the ingredient or archive dependent recipes first, starting with the parent recipes. Restore ingredients before restoring their recipes. Saving or restoring a recipe checks its nested ingredients too.

Preserve the validated destination and dependency checks during upgrades.

## Count scan retries

A scan ID belongs to one count session and barcode. An exact retry in an open session returns the recorded package quantity; reuse in another session or for another barcode is rejected, including concurrent submissions. The scan ID identifies a single logical scan; use a new ID for each newly scanned container.

## Public entry points

| Import suffix              | Purpose                                                 |
| -------------------------- | ------------------------------------------------------- |
| root                       | createKitchen and domain types/errors                   |
| /cards                     | allergensFor, lineLabel                                 |
| /recipe-scale              | decimal, scaleLine, weightTargets, packageFactor, batch |
| /scan-queue                | createScanQueue                                         |
| /supplier-validation       | validateSupplier, parseSupplierId                       |
| /barcode-validation        | barcodeText, packageDetails, checkPackageUnit           |
| /purchase-order-validation | orderId, validateOrder                                  |

The root returns inventory, barcode/count, supplier, purchasing, receipt, ingredient and recipe operations. Use the validation subpaths for input previews; authoritative validation still occurs on the server.

### Count policy

Set countPolicy to "shift" (default) for complete counts of all active ingredients, or "physical" for selected-item counts. The session must contain actual scan or manual records; missing quantities are not assumed zero. Completion rejects stale balances. Use closeCount(sessionId, actor, "cancel") to abandon a count without applying stock changes. The host authorizes every read, including private photos and histories.

## Disposable local example

Run from the built workspace. This adapter is **only** for single-connection PGlite demonstrations; its read batch uses Promise.all and its pool methods do not provide real independent connections. Production must supply its own transactional read adapter and fresh pool per write. The actor here is synthetic, not a request identity.

```js
import { PGlite } from "@electric-sql/pglite";
import { initialize, provision } from "@sabersams/culina-db/migrations";
import { createKitchen } from "@sabersams/culina-kitchen";

const db = new PGlite();
try {
  await initialize(db);
  await provision(db, { ownerGithubId: "12345", locationId: "kitchen", locationName: "Kitchen" });
  const query = async (text, params = []) => {
    const result = await db.query(text, params);
    return { ...result, rowCount: result.rows.length || result.affectedRows };
  };
  const rows = async (...args) => (await query(...args)).rows;
  const sql = (parts, ...values) =>
    rows(
      parts.reduce((s, p, i) => s + "$" + i + p),
      values,
    );
  sql.query = rows;
  sql.transaction = (queries) => Promise.all(queries);
  const kitchen = createKitchen({
    locationId: "kitchen",
    categories: ["recipes"],
    db: {
      sql: () => sql,
      pool: () => ({ connect: async () => ({ query, release() {} }), async end() {} }),
    },
  });
  console.log(await kitchen.listIngredients()); // []
} finally {
  await db.close();
}
```
