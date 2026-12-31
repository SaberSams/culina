import { withDatabase } from "../lib/db/index.ts";
import { databaseUrl, issuer } from "../lib/config.ts";
import { neonId } from "../lib/membership.ts";
import { connection } from "../lib/storage.ts";
import { hosted, value } from "../lib/environment.ts";
import { initializePlatform, setupTarget } from "./initialize.ts";

async function main() {
  const command = process.argv[2];
  if (hosted() || !["init", "upgrade"].includes(command) || process.argv.length !== 3)
    throw Error();
  const runtime = databaseUrl("DATABASE_URL");
  const migration = databaseUrl("MIGRATION_DATABASE_URL");
  const target = setupTarget(runtime, migration);
  const subject = value("OWNER_NEON_ID");
  if (!neonId(subject)) throw Error();
  const link = { subject, issuer: issuer() };
  const operation =
    command === "init"
      ? { kind: "init" as const, ownerActorId: "1", link }
      : {
          kind: "upgrade" as const,
          importSettings: false,
          link,
          existingActor: value("EXISTING_ACTOR_ID"),
        };
  await withDatabase(connection(migration), (operator) =>
    withDatabase(connection(runtime), (reader) =>
      initializePlatform(operator, reader, target, operation),
    ),
  );
  console.log("Database verified. Sign in with the linked Neon Auth account.");
}
main().catch(() => {
  console.error(
    "Setup stopped. Check the target, role permissions, owner mapping and installation history. No credentials are printed.",
  );
  process.exitCode = 1;
});
