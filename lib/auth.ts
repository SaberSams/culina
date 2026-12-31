import "server-only";
import { createNeonAuth } from "@neon/auth/next/server";
import { authConfig } from "./config.ts";
import { exampleMode } from "./deployment.mjs";
import { identity } from "./access.ts";
import { member } from "./membership.ts";
import { storage } from "./runtime.ts";

// Construct lazily so a clean build and the synthetic database require no secrets.
export function neonAuth() {
  const { baseUrl, secret } = authConfig();
  return createNeonAuth({ baseUrl, cookies: { secret, sessionDataTtl: 0 } });
}
export async function verifySession() {
  if (exampleMode()) return identity("example", "1");
  if (!process.env.NEON_AUTH_BASE_URL || !process.env.NEON_AUTH_COOKIE_SECRET) return null;
  const { data, error } = await neonAuth().getSession();
  if (error || !data?.user) return null;
  const { pool } = await storage();
  return member(pool, authConfig().baseUrl, data.user);
}
