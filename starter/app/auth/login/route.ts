import { NextResponse } from "next/server";
import { cookieName, cookieOptions, startLogin, unavailable } from "../../../lib/auth.ts";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export function GET() {
  try {
    const { redirect, cookie, age } = startLogin();
    const response = NextResponse.redirect(redirect);
    response.cookies.set(cookieName("state"), cookie, cookieOptions(age));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return unavailable();
  }
}
