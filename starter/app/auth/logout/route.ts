import { NextRequest, NextResponse } from "next/server";
import { cookieName, cookieOptions } from "../../../lib/auth.ts";
import { canonicalOrigin } from "../../../lib/environment.ts";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export function POST(request: NextRequest) {
  const origin = canonicalOrigin();
  if (request.headers.get("origin") !== origin) return new Response(null, { status: 403 });
  const response = NextResponse.redirect(origin + "/", 303);
  response.cookies.set(cookieName("session"), "", cookieOptions(0));
  response.cookies.set(cookieName("state"), "", cookieOptions(0));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
