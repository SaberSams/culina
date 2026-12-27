/** Implement with a parameterized SQL tag and one leased connection per write. */
// PostgreSQL projections vary by query. Match the pg driver row contract at this boundary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rows = Record<string, any>[];
export interface Sql {
  (parts: TemplateStringsArray, ...values: unknown[]): Promise<Rows>;
  query(text: string, values: unknown[]): Promise<Rows>;
  transaction<T extends Promise<Rows>[]>(queries: [...T]): Promise<{ [I in keyof T]: Rows }>;
}
export interface PoolClient {
  query(text: string, values?: unknown[]): Promise<{ rows: Rows; rowCount: number | null }>;
  /** Pass true to discard a connection after a failed BEGIN or ROLLBACK. */
  release(discard?: boolean): void;
}
export interface KitchenSettings {
  locationId: string;
  categories: readonly string[];
  /** Existing installations must use their legacy lock during rolling upgrades. */
  countPolicy?: "shift" | "physical";
  recipeLock?: number;
  db: { sql(): Sql; pool(): { connect(): Promise<PoolClient>; end(): Promise<void> } };
}
