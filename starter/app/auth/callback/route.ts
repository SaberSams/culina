import { NextRequest, NextResponse } from "next/server";
import { cookieName, cookieOptions, finishLogin, unavailable } from "../../../lib/auth.ts";
import { authConfig } from "../../../lib/config.ts";
import { canEnter } from "../../../lib/host.ts";
import { acceptOwner } from "../../../lib/owner-claim.ts";
import { runtimePool } from "../../../lib/runtime.ts";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  let origin: string;
  try {
    origin = authConfig().origin;
  } catch {
    return unavailable();
  }

  let session: Awaited<ReturnType<typeof finishLogin>> = null;
  let reason = "oauth";
  try {
    const query = request.nextUrl.searchParams;
    if (
      !query.has("error") &&
      query.getAll("code").length === 1 &&
      query.getAll("state").length === 1
    ) {
      const candidate = await finishLogin(
        query.get("code"),
        query.get("state"),
        request.cookies.get(cookieName("state"))?.value,
      );
      if (candidate) {
        reason = "database";
        const accepted =
          candidate.claim === null ||
          (await acceptOwner(runtimePool(), candidate.user, candidate.claim));
        if (accepted && (await canEnter(candidate.user))) session = candidate;
        else reason = "membership";
      }
    }
  } catch {
    // Only the stage is reported. Never forward a provider error or database message.
  }
  const response = NextResponse.redirect(
    origin +
      (session
        ? session.claim === null
          ? "/admin"
          : "/admin/setup"
        : "/admin/sign-in?denied=1&reason=" + reason),
    303,
  );
  response.cookies.set(cookieName("state"), "", cookieOptions(0));
  if (session)
    response.cookies.set(cookieName("session"), session.cookie, cookieOptions(session.age));
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
