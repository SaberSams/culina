import { canonicalOrigin } from "../../../../lib/environment.ts";
import { owner } from "../../../../lib/host.ts";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  const origin = canonicalOrigin();
  const headers = { "Cache-Control": "private, no-store" };
  const deny = () =>
    new Response("Access denied. Return to the dashboard and check your account.", {
      status: 403,
      headers,
    });
  if (
    request.headers.get("origin") !== origin ||
    new URL(request.url).search ||
    request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded"
  )
    return deny();
  let result: string;
  try {
    const editor = await owner();
    if (!editor) return deny();
    result = await editor.save(await request.formData());
  } catch {
    result = "unknown";
  }
  if (result === "denied") return deny();
  const path = result === "exit" ? "/admin" : "/admin/settings?result=" + result + "#feedback";
  return new Response(null, { status: 303, headers: { ...headers, Location: origin + path } });
}
