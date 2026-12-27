# Transactions and reliability

Kitchen owns multi-statement workflow transaction boundaries. Each transaction leases a fresh pool client, begins at READ COMMITTED, locks the active owner, performs work, commits or rolls back, releases the client and ends the pool lease returned by the adapter. In the starter, each write gets its own wrapper around the cached PostgreSQL pool. Ending the wrapper leaves the pool available for later requests. Hosts returning a dedicated pool per write still close that pool after every transaction. A failed BEGIN or rollback discards the client. Single-statement guarded operations retain their atomic SQL implementation.

Supplier, preferred unit, listing, price and production writes lock the matching active owner row with `FOR SHARE` in the guarded statement. At READ COMMITTED, a pending revocation that already holds the row lock makes the writer wait and recheck eligibility. If the writer locks first, it can complete before revocation. Check runtime grants before upgrading. PostgreSQL locking reads require SELECT and UPDATE privilege on at least one column of the locked table. Avoid granting unrestricted account editing.

Database inputs are revalidated at write boundaries. Migrations enforce inventory quantity constraints and preserve historical nullable values. Transaction-scoped locks serialize stock operation UUIDs. Exact retries are no-ops; conflicting or ambiguous UUID reuse is rejected. Count scans use a UUID scoped to session and barcode; competing submissions cannot silently duplicate a scan. Closed sessions reject subsequent mutations.

Session locks and balance locks protect count completion; stale balances cause rejection rather than overwriting newer changes. Cancellation is distinct from completion. After ambiguous commitment, inspect recorded state before resubmitting operations that do not have a documented idempotency contract.

Use `npm run check` and the disposable PostgreSQL concurrency test described in [verification](verification.md). Regression coverage lives in `tests/transaction.test.mjs`, `tests/kitchen.test.mjs`, `tests/database.test.mjs`, `tests/modules.test.mjs` and `scripts/check-postgres.mjs`.

Do not assume every write is retry-safe. Keep actor authorization, pool cleanup and connection target checks in place during upgrades.
