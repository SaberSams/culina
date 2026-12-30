import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { cookies } from "next/headers";
import { identity } from "@sabersams/culina-auth";
import { authConfig, databaseUrl } from "./config.ts";
import { installationId } from "./installation.ts";

const maxAge = 8 * 60 * 60;
const stateAge = 10 * 60;
const ordinaryLogin = "00000000-0000-0000-0000-000000000000";
type Payload = { value: string; expires: number };
type Purpose = "state" | "session";

export function unavailable() {
  return new Response("Sign-in is unavailable. Check the application origin and GitHub settings.", {
    status: 503,
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}

export function cookieName(purpose: Purpose) {
  return (authConfig().origin.startsWith("https:") ? "__Host-" : "") + "culina-" + purpose;
}
export function cookieOptions(age: number) {
  return {
    httpOnly: true,
    secure: authConfig().origin.startsWith("https:"),
    sameSite: "lax" as const,
    path: "/",
    maxAge: age,
  };
}
// Bind both OAuth state and the session to the trusted deployment and database.
function binding(purpose: Purpose) {
  const { origin, clientId } = authConfig();
  const db = new URL(databaseUrl("DATABASE_URL"));
  const scope = [origin, purpose, clientId, db.host, db.pathname];
  if (process.env.CULINA_INSTALLATION_ID !== undefined) scope.push(installationId());
  return Buffer.from(JSON.stringify(scope));
}
function seal(purpose: Purpose, value: string, age: number) {
  const { key } = authConfig();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(binding(purpose));
  const body = Buffer.concat([
    cipher.update(JSON.stringify({ value, expires: Date.now() + age * 1000 })),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}
function unseal(purpose: Purpose, token: string | undefined): string | null {
  if (!token || token.length > 4000 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const { key } = authConfig();
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 29 || raw.toString("base64url") !== token) return null;
    const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    decipher.setAAD(binding(purpose));
    decipher.setAuthTag(raw.subarray(12, 28));
    const payload: Payload = JSON.parse(
      Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8"),
    );
    if (
      typeof payload.value !== "string" ||
      !payload.value ||
      !Number.isSafeInteger(payload.expires) ||
      payload.expires <= Date.now()
    )
      return null;
    return payload.value;
  } catch {
    return null;
  }
}
function equal(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function startLogin(claim: string | null = null) {
  const { clientId, callback } = authConfig();
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const redirect = new URL("https://github.com/login/oauth/authorize");
  redirect.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callback,
    state,
    // Manifest-registered GitHub Apps support only offline_access. OAuth Apps keep their scopes.
    scope: clientId.startsWith("Iv") ? "offline_access" : "read:user offline_access",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    allow_signup: "false",
  }).toString();
  // GitHub OAuth App server-side code exchange binds the code to the app secret, redirect and state.
  // Keep the server-selected attempt inside the encrypted cookie, out of OAuth URLs.
  const cookie = seal("state", [state, verifier, claim ?? ordinaryLogin].join("."), stateAge);
  return { redirect, cookie, age: stateAge };
}
async function providerIdentity(token: string) {
  if (!/^[A-Za-z0-9_]{10,512}$/.test(token)) return null;
  const response = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  const data: { id?: unknown } = await response.json();
  return typeof data.id === "number" && Number.isSafeInteger(data.id)
    ? identity("github", String(data.id))
    : null;
}
export async function finishLogin(
  code: string | null,
  state: string | null,
  cookie: string | undefined,
) {
  const [expected, verifier, attempt, extra] = (unseal("state", cookie) ?? "").split(".");
  if (
    !expected ||
    !verifier ||
    !/^[A-Za-z0-9_-]{43}$/.test(verifier) ||
    !attempt ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(attempt) ||
    extra !== undefined ||
    !state ||
    state.length > 128 ||
    !equal(state, expected) ||
    !code ||
    code.length > 512
  )
    return null;
  const { clientId, clientSecret, callback } = authConfig();
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      code_verifier: verifier,
      redirect_uri: callback,
    }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  const data: { access_token?: unknown; token_type?: unknown; expires_in?: unknown } =
    await response.json();
  if (typeof data.access_token !== "string" || data.token_type !== "bearer") return null;
  const user = await providerIdentity(data.access_token);
  const age =
    typeof data.expires_in === "number" && Number.isSafeInteger(data.expires_in)
      ? Math.min(maxAge, data.expires_in)
      : maxAge;
  return user && age > 0
    ? {
        user,
        claim: attempt === ordinaryLogin ? null : attempt,
        cookie: seal("session", user.subject + "." + data.access_token, age),
        age,
      }
    : null;
}
export async function verifySession() {
  try {
    const cookie = (await cookies()).get(cookieName("session"))?.value;
    const [subject, token] = (unseal("session", cookie) ?? "").split(".");
    if (!subject || !token) return null;
    const user = await providerIdentity(token);
    return user?.subject === subject ? user : null;
  } catch {
    return null;
  }
}
