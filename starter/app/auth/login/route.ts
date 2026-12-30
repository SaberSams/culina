import { NextResponse } from "next/server";
import { cookieName, cookieOptions, startLogin, unavailable } from "../../../lib/auth.ts";
import { pendingClaim } from "../../../lib/owner-claim.ts";
import { runtimePool } from "../../../lib/runtime.ts";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET() {
  try {
    const claim =
      process.env.CULINA_INSTALLATION_ID === undefined ? null : await pendingClaim(runtimePool());
    const { redirect, cookie, age } = startLogin(claim);
    const response = NextResponse.redirect(redirect);
    response.cookies.set(cookieName("state"), cookie, cookieOptions(age));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return unavailable();
  }
}
