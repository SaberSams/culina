import "server-only";
import { checkInstallation } from "@sabersams/culina-db/installation";
import { databaseUrl, publicConfig } from "./config.ts";
import { readConfiguration } from "./configuration.ts";
import { connection, createStorage } from "./storage.ts";

let pool: ReturnType<typeof connection> | undefined;
let installation: ReturnType<typeof createStorage> | undefined;
let revision: number | undefined;

export function invalidateConfiguration() {
  installation = undefined;
}

export async function storage() {
  pool ??= connection(databaseUrl("DATABASE_URL"));
  // Even warm workers check the authoritative snapshot. Never serve an earlier
  // revision after a failed read, or migrate with application credentials.
  const current = await readConfiguration(pool);
  if (installation && current.revision === revision) return installation;
  const config = publicConfig(current.settings);
  await checkInstallation(pool, config.plan);
  installation = createStorage(pool, config);
  revision = current.revision;
  return installation;
}
