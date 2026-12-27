export interface Session {
  /** Execute trusted, potentially multi-statement SQL on the same connection. */
  exec(sql: string): Promise<unknown>;
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
export interface Database {
  transaction<T>(work: (tx: Session) => Promise<T>): Promise<T>;
}

/** Adapter for an exclusively leased PostgreSQL client. Discard the client if rollback fails. */
export function dedicatedClient(client: Session): Database {
  let busy = false;
  return {
    async transaction<T>(work: (tx: Session) => Promise<T>) {
      if (busy) throw new Error("Connection already in use");
      busy = true;
      try {
        await client.exec("BEGIN");
        try {
          const result = await work(client);
          await client.exec("COMMIT");
          return result;
        } catch (error) {
          try {
            await client.exec("ROLLBACK");
          } catch (rollback) {
            throw new AggregateError([error, rollback], "Rollback failed; discard connection", {
              cause: rollback,
            });
          }
          throw error;
        }
      } finally {
        busy = false;
      }
    },
  };
}

/** Scope a single-use PostgreSQL pool to one installation or rehearsal. */
export async function withDatabase<T>(
  pool: {
    connect(): Promise<{
      query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
      release(discard: boolean): void;
    }>;
    end(): Promise<unknown>;
  },
  work: (db: Database) => Promise<T>,
): Promise<T> {
  try {
    const client = await pool.connect();
    let active = true;
    const query = (text: string, values?: unknown[]) => {
      if (!active) throw Error("Database lease expired");
      return client.query(text, values);
    };
    try {
      return await work(dedicatedClient({ exec: query, query }));
    } finally {
      active = false;
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}

export interface InventoryRow {
  id: string;
  name: string;
  unit: string;
  preferred_unit: string;
  par_level: string | null;
  reorder_point: string | null;
  quantity: string | null;
}
/** Server-only operational read. The host must authorize the caller and bind its own location. */
export async function inventoryAt(session: Pick<Session, "query">, locationId: string) {
  if (!locationId.trim()) throw Error("Missing stock location");
  const result = await session.query(
    `SELECT i.id,i.name,i.unit,i.preferred_unit,i.par_level::text AS par_level,
 i.reorder_point::text AS reorder_point,b.quantity::text AS quantity
 FROM public.ingredient_catalog i LEFT JOIN public.inventory_balances b
 ON b.ingredient_id=i.id AND b.location_id=$1 WHERE NOT i.archived ORDER BY lower(i.name),i.id`,
    [locationId],
  );
  return result.rows as unknown as InventoryRow[];
}
