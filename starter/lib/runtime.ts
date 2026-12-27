import "server-only";
import { checkInstallation } from "@sabersams/culina-db/installation";
import { databaseUrl, publicConfig } from "./config.ts";
import { connection, createStorage } from "./storage.ts";

let installation: ReturnType<typeof createStorage> | undefined;
let ready: Promise<void> | undefined;
export async function storage() {
  const config = publicConfig();
  installation ??= createStorage(connection(databaseUrl("DATABASE_URL")), config);
  // A serverless cold start must also fail closed; do not run a migration here.
  ready ??= checkInstallation(installation.pool, config.plan).catch((error) => {
    ready = undefined;
    throw error;
  });
  await ready;
  return installation;
}
