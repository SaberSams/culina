import { randomUUID } from "node:crypto";
import type { Identity } from "@sabersams/culina-auth";
import type { Session } from "@sabersams/culina-db";
import { installationId } from "./installation.ts";

type Reader = Pick<Session, "query">;

/** Snapshot the authorization before leaving for GitHub. Never accept a claim from the URL. */
export async function pendingClaim(reader: Reader) {
  const { rows } = await reader.query(
    `SELECT owner_pending, claim_id FROM culina_setup.installation
     WHERE id=$1::uuid AND database_name=current_database() AND runtime_login=current_user
       AND session_user=current_user AND stage='ready'`,
    [installationId()],
  );
  if (rows.length !== 1 || typeof rows[0].owner_pending !== "boolean")
    throw Error("Installation unavailable");
  if (!rows[0].owner_pending) return null;
  // Before issuance, allow the same redirect but never accept this attempt as an ordinary login.
  return typeof rows[0].claim_id === "string" ? rows[0].claim_id : randomUUID();
}

/** Called only after verification against GitHub's user endpoint. */
export async function acceptOwner(reader: Reader, verified: Identity, attempt: string) {
  if (verified.provider !== "github" || !/^[1-9][0-9]{0,19}$/.test(verified.subject)) return false;
  const { rows } = await reader.query(
    "SELECT culina_setup.accept_owner($1::uuid,$2::uuid,$3::text) AS accepted",
    [installationId(), attempt, verified.subject],
  );
  return rows.length === 1 && rows[0].accepted === true;
}
