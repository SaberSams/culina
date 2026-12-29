import { databaseUrl } from "../lib/config.ts";
import { hosted, oauthEndpoints } from "../lib/environment.ts";
import { setupTarget } from "./initialize.ts";

// Only public values travel in argv. Compare with the operator shell without a network request.
function review() {
  if (hosted()) return "Run outside Vercel in a trusted operator shell.";
  const [direct, callback] = process.argv.slice(2);
  if (process.argv.length !== 4 || !direct || !callback)
    return "Supply the reviewed direct Neon hostname and registered GitHub callback.";
  const endpoints = oauthEndpoints();
  if (!endpoints.origin.startsWith("https://") || callback !== endpoints.callback)
    return "Check APP_ORIGIN and the exact HTTPS callback registered with GitHub.";

  const runtime = databaseUrl("DATABASE_URL");
  const operator = databaseUrl("MIGRATION_DATABASE_URL");
  setupTarget(runtime, operator);
  const [name, ...suffix] = direct.split(".");
  if (!/^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(direct) || name.endsWith("-pooler"))
    return "Use the direct compute hostname for the intended Neon branch.";
  const pooler = [name + "-pooler", ...suffix].join(".");
  const app = new URL(runtime);
  const migration = new URL(operator);
  if (
    migration.hostname !== direct ||
    ![direct, pooler].includes(app.hostname) ||
    [app, migration].some((url) => url.port && url.port !== "5432")
  )
    return "Confirm the branch endpoint and port. The operator needs the direct connection.";
}

try {
  const problem = review();
  if (problem) {
    console.error(problem);
    process.exitCode = 1;
  } else {
    console.log("Local settings match. Verify provider scopes, TLS and role grants separately.");
  }
} catch {
  console.error(
    "Check the origin, installation UUID, database, distinct logins and verified TLS URLs.",
  );
  process.exitCode = 1;
}
