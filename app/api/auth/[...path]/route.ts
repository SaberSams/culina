import { neonAuth } from "../../../../lib/auth.ts";
import { exampleMode } from "../../../../lib/deployment.mjs";
import { canonicalOrigin } from "../../../../lib/environment.ts";

export const dynamic = "force-dynamic";
const routes = new Set([
  "POST email-otp/send-verification-otp",
  "POST sign-in/email-otp",
  "GET get-session",
  "POST sign-out",
]);
async function handler(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  try {
    const { path } = await ctx.params;
    if (
      exampleMode() ||
      path.some((p) => !/^[a-z-]+$/.test(p)) ||
      !routes.has(request.method + " " + path.join("/"))
    )
      return new Response(null, { status: 404 });
    if (request.method === "POST" && request.headers.get("origin") !== canonicalOrigin())
      return new Response(null, { status: 403 });
    const auth = neonAuth().handler();
    return await (request.method === "GET" ? auth.GET : auth.POST)(request, ctx);
  } catch {
    return Response.json(
      { message: "Sign-in is unavailable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
export { handler as GET, handler as POST };
