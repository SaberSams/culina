import { identity } from "./access.ts";
import type { Session } from "./db/index.ts";

export function neonId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)
  );
}

// Only the server SDK may supply the session. Resolve a stable, per-business
// actor; matching email, provider roles and numeric legacy IDs confer no access.
export async function member(
  reader: Pick<Session, "query">,
  issuer: string,
  user: { id: string; emailVerified: boolean } | undefined,
) {
  if (!user?.emailVerified || !neonId(user.id)) return null;
  const { rows } = await reader.query(
    `SELECT a.github_id AS actor FROM culina_config.neon_accounts n
    JOIN public.manager_accounts a ON a.github_id=n.actor_id
    WHERE n.issuer=$1 AND n.subject=$2::uuid AND a.active`,
    [issuer, user.id],
  );
  return rows.length === 1 ? identity("account", rows[0].actor) : null;
}
