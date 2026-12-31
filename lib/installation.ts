import type { Session } from "./db/index.ts";
import { value } from "./environment.ts";

type Reader = Pick<Session, "query">;

export function runtimeBinding() {
  const raw = process.env.DATABASE_URL;
  const label = raw && URL.canParse(raw) ? new URL(raw).searchParams.get("application_name") : null;
  const bound = label?.startsWith("culina-") ? label.slice(7) : undefined;
  if (process.env.CULINA_INSTALLATION_ID !== undefined) {
    const id = installationId(value("CULINA_INSTALLATION_ID"));
    if (bound !== undefined && id !== bound) throw Error("Conflicting installation ID");
    return id;
  }
  return bound === undefined ? undefined : installationId(bound);
}
export function installationId(id: string = value("CULINA_INSTALLATION_ID")): string {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id))
    throw Error("Invalid configuration: CULINA_INSTALLATION_ID");
  return id.toLowerCase();
}

export function endpoint(url: string) {
  // Invalid URL exceptions may contain the input, including credentials.
  if (!URL.canParse(url)) throw Error("Invalid PostgreSQL connection");
  const parsed = new URL(url);
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !parsed.username ||
    !parsed.password ||
    !parsed.hostname ||
    parsed.pathname.length < 2 ||
    parsed.hash
  )
    throw Error("Invalid PostgreSQL connection");
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) &&
    parsed.searchParams.get("sslmode") !== "verify-full"
  )
    throw Error("Remote connections require sslmode=verify-full");
  // Do not let driver parameters override a reviewed endpoint, login or TLS policy.
  for (const key of parsed.searchParams.keys()) {
    if (
      !["sslmode", "channel_binding", "application_name", "connect_timeout"].includes(key) ||
      parsed.searchParams.getAll(key).length !== 1
    )
      throw Error("Unsupported connection options");
  }
  return {
    database: decodeURIComponent(parsed.pathname.slice(1)),
    login: decodeURIComponent(parsed.username),
  };
}

/** Read only the public-to-runtime part of the operator binding. No unbound fallback after setup. */
export async function installationState(
  tx: Reader,
  expected: string | undefined,
  verifying = false,
) {
  const present = await tx.query("SELECT to_regnamespace('culina_setup') IS NOT NULL AS managed");
  if (present.rows[0]?.managed === false) return expected ? "partial" : "unbound";
  if (!expected) return "target";
  const { rows } = await tx.query(
    `SELECT stage, owner_pending, id=$1::uuid AND database_name=current_database() AND
            runtime_login=current_user AND session_user=current_user AS matches
     FROM culina_setup.installation`,
    [expected],
  );
  if (rows.length !== 1 || rows[0].matches !== true) return "target";
  if (
    rows[0].owner_pending === true &&
    (rows[0].stage === "ready" || (verifying && rows[0].stage === "installed"))
  )
    return "claim";
  if (rows[0].stage === "ready") return "ready";
  if (rows[0].stage === "installed") return "installed";
  return "partial";
}

export async function requireInstallation(tx: Reader, onPending?: () => never) {
  const state = await installationState(tx, runtimeBinding());
  if (state === "claim") onPending?.();
  if (state !== "ready" && state !== "unbound") throw Error("Installation unavailable");
}
