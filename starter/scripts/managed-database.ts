import { withDatabase, type Session } from "@sabersams/culina-db";
import { installationId } from "../lib/installation.ts";
import { authorizeOwner, initializePlatform, setupTarget } from "./initialize.ts";
import { newPlan, prepareRoles, roleNames } from "./neon-setup.ts";

type Connect = (url: string) => Parameters<typeof withDatabase>[0];
type Target = { database: string; owner: string; scope: string; operation: string };
type Login = (role: string) => Promise<URL>;

// No passwords, tokens or account details are stored in the marker. The UUID and
// deployment fingerprint must survive a runner loss immediately after role creation.
async function record(tx: Session, scope: string, id: string) {
  if (!/^[a-f0-9]{64}$/.test(scope)) throw Error("Invalid deployment");
  const marker = scope + ":" + installationId(id);
  await tx.exec(`CREATE SCHEMA culina_managed;
    REVOKE ALL ON SCHEMA culina_managed FROM PUBLIC;
    COMMENT ON SCHEMA culina_managed IS '${marker}'`);
}

async function binding(tx: Session, admin: URL, scope: string) {
  await tx.exec("SET LOCAL search_path=pg_catalog,pg_temp");
  const { rows } = await tx.query(
    `SELECT current_database()::text=$1 AND current_user::text=$2 AND session_user=current_user AS bound,
            n.oid IS NOT NULL AS present, pg_get_userbyid(n.nspowner)=current_user AS ours,
            obj_description(n.oid,'pg_namespace') AS marker
       FROM (SELECT 1) AS seed LEFT JOIN pg_namespace n ON n.nspname='culina_managed'`,
    [admin.pathname.slice(1), admin.username],
  );
  if (rows.length !== 1 || rows[0].bound !== true) throw Error("Database mismatch");
  if (rows[0].present === false) return null;
  const marker = rows[0].marker;
  if (!rows[0].ours || typeof marker !== "string" || !marker.startsWith(scope + ":"))
    throw Error("Deployment binding mismatch");
  return installationId(marker.slice(scope.length + 1));
}

export async function managedDatabase(
  connect: Connect,
  target: Target,
  login: Login,
  report: (stage: string) => void,
  verifySettings: (id: string | null, runtime?: string) => void,
) {
  const { operation, owner, database, scope } = target;
  if (!["install", "connect-existing", "authorize-owner", "upgrade"].includes(operation))
    throw Error("Invalid operation");
  const names = roleNames(database);
  const admin = await login("neondb_owner");
  // Keep the administrator lease separate from all installation and claim SQL.
  const id = await withDatabase(connect(admin.href), async (db) => {
    const saved = await db.transaction((tx) => binding(tx, admin, scope));
    if (saved) return saved;
    verifySettings(null);
    if (operation === "connect-existing") return null;
    if (operation !== "install") throw Error("Missing deployment binding");
    const plan = newPlan(admin, owner);
    await prepareRoles(db, admin, plan, false, (tx) =>
      record(tx, scope, plan.CULINA_INSTALLATION_ID),
    );
    return plan.CULINA_INSTALLATION_ID;
  });

  // Neon holds the generated passwords. Never reset either role to recover a run.
  report("logins");
  const runtime = await login(names.runtime);
  const operator = await login(names.operator);
  if (
    runtime.password === operator.password ||
    [operator, runtime].some(
      (url) =>
        url.host !== admin.host ||
        url.pathname !== admin.pathname ||
        url.password === admin.password,
    )
  )
    throw Error("Login mismatch");

  report("verification");
  if (id) verifySettings(id, runtime.href);
  const uuid = await withDatabase(connect(operator.href), (writer) =>
    withDatabase(connect(runtime.href), async (reader) => {
      let expected = id;
      if (!expected) {
        // An explicit transfer from setup:neon can only attach a finished installation
        // pinned to the dispatching owner. Never initialize an unrecognized pair.
        expected = await writer.transaction(async (tx) => {
          await tx.exec("SET TRANSACTION READ ONLY");
          const { rows } = await tx.query(
            `SELECT id FROM culina_setup.installation
               WHERE singleton AND database_name=current_database() AND stage='ready'
                 AND initial_owner=$1 AND runtime_login=$2 AND operator_login=current_user
                 AND current_user=session_user`,
            [owner, names.runtime],
          );
          if (rows.length !== 1 || typeof rows[0].id !== "string")
            throw Error("Unknown installation");
          return installationId(rows[0].id);
        });
      }
      const bound = setupTarget(runtime.href, operator.href, expected);
      if (operation === "authorize-owner") await authorizeOwner(writer, reader, bound, owner);
      else if (operation === "upgrade")
        await initializePlatform(
          writer,
          reader,
          bound,
          { kind: "upgrade", importSettings: false },
          report,
        );
      else
        await initializePlatform(
          writer,
          reader,
          bound,
          { kind: "init", ownerGithubId: owner },
          report,
        );
      return bound.id;
    }),
  );
  if (!id) {
    // Record the binding only after the existing checkpoints and both identities pass.
    await withDatabase(connect(admin.href), (db) =>
      db.transaction(async (tx) => {
        if (await binding(tx, admin, scope)) throw Error("Concurrent binding");
        await record(tx, scope, uuid);
      }),
    );
  }
  return { DATABASE_URL: runtime.href, CULINA_INSTALLATION_ID: uuid };
}
