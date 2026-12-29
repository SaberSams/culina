import { canonicalOrigin } from "../../../../lib/environment.ts";
import { readOwnerForm } from "../../../../lib/upload.ts";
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
    !["application/x-www-form-urlencoded", "multipart/form-data"].includes(
      request.headers.get("content-type")?.split(";")[0] ?? "",
    )
  )
    return deny();
  let result: string;
  try {
    const editor = await owner();
    if (!editor) return deny();
    const form = await readOwnerForm(request);
    result = form ? await editor.save(form) : "image";
  } catch {
    result = "unknown";
  }
  if (result === "denied") return deny();
  const path = result === "exit" ? "/admin" : "/admin/settings?result=" + result + "#feedback";
  return new Response(null, { status: 303, headers: { ...headers, Location: origin + path } });
}
