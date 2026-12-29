import { canonicalOrigin } from "../../../../lib/environment.ts";
import { owner } from "../../../../lib/host.ts";
import { readOwnerForm } from "../../../../lib/upload.ts";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  const origin = canonicalOrigin();
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  const deny = () => new Response("Owner access required.", { status: 403, headers });
  if (
    request.headers.get("origin") !== origin ||
    new URL(request.url).search ||
    request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded"
  )
    return deny();
  let result = "unknown";
  try {
    const editor = await owner();
    if (!editor) return deny();
    const form = await readOwnerForm(request);
    result = form ? await editor.advanceSetup(form) : "invalid";
  } catch {
    // An interrupted response can follow a committed revision. Read the current step again.
  }
  if (result === "denied") return deny();
  const location =
    origin + "/admin/setup" + (result === "saved" ? "" : "?result=" + result + "#feedback");
  return new Response(null, { status: 303, headers: { ...headers, Location: location } });
}
