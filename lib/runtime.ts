import "server-only";
import { isDeepStrictEqual } from "node:util";
import { checkInstallation } from "./db/installation.ts";
import { exampleMode } from "./deployment.mjs";
import { databaseUrl, publicConfig } from "./config.ts";
import { requireInstallation } from "./installation.ts";
import { readConfiguration } from "./configuration.ts";
import { connection, createStorage } from "./storage.ts";

let endpoint: string | undefined;
let pool: ReturnType<typeof connection> | undefined;
let installation: ReturnType<typeof createStorage> | undefined;
let revision: number | undefined;

export function invalidateConfiguration() {
  installation = undefined;
}

export function runtimePool() {
  const url = databaseUrl("DATABASE_URL");
  if (endpoint && endpoint !== url) throw Error("Restart the host after changing installations");
  pool ??= connection(url);
  endpoint = url;
  return pool;
}

let sample: Promise<ReturnType<typeof createStorage>> | undefined;
export async function storage(onPending?: () => never) {
  if (exampleMode()) {
    return (sample ??= import("./example.ts").then((m) => m.openExample()));
  }
  const pool = runtimePool();
  // Even warm workers check the authoritative snapshot. Never serve an earlier
  // revision after a failed read, or migrate with application credentials.
  await requireInstallation(pool, onPending);
  const current = await readConfiguration(pool);
  const config = publicConfig(current.settings);
  if (
    installation &&
    current.revision === revision &&
    isDeepStrictEqual(installation.config, config)
  )
    return installation;
  await checkInstallation(pool, config.plan);
  installation = createStorage(pool, config);
  revision = current.revision;
  return installation;
}
