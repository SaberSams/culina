import type { KitchenSettings, PoolClient } from "./driver.ts";

/**
 * Every mutation owns one pool lease. A fresh READ COMMITTED snapshot after a
 * lock wait is required for replay and state-transition checks.
 */
export async function withTransaction<T>(
  db: KitchenSettings["db"],
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const pool = db.pool();
  try {
    const client = await pool.connect();
    let discard = true;
    try {
      await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      try {
        const result = await work(client);
        await client.query("COMMIT");
        discard = false;
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
          discard = false;
        } catch (rollback) {
          throw new AggregateError([error, rollback], "Rollback failed; discard connection", {
            cause: rollback,
          });
        }
        throw error;
      }
    } finally {
      client.release(discard);
    }
  } finally {
    await pool.end();
  }
}

/** Hold the authorization lock until commit so revocation cannot race a mutation. */
export async function requireActiveOwner(
  client: PoolClient,
  actor: string,
  error: () => Error = () => new Error("Owner not active."),
) {
  const owner = await client.query(
    "SELECT 1 FROM manager_accounts WHERE github_id=$1 AND active AND role='owner' FOR SHARE",
    [actor],
  );
  if (owner.rowCount !== 1) throw error();
}

/** Validate the installation's designated stock location, holding its row lock. */
export async function requireStockLocation(
  client: PoolClient,
  locationId: string,
  error: () => Error = () => new Error("Invalid stock location."),
) {
  const location = await client.query(
    "SELECT 1 FROM culina_stock_location WHERE location_id=$1 FOR SHARE",
    [locationId],
  );
  if (location.rowCount !== 1) throw error();
}
