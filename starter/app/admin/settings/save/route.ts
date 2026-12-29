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
  let website = false;
  let preview = false;
  try {
    const editor = await owner();
    if (!editor) return deny();
    const form = await readOwnerForm(request);
    const kind = form?.get("kind");
    website = kind === "draft" || kind === "publish" || kind === "withdraw";
    preview = kind === "draft";
    result = form ? await editor.save(form) : "image";
  } catch {
    result = "unknown";
  }
  if (result === "denied") return deny();
  const path =
    result === "exit"
      ? "/admin"
      : website && preview && result === "saved"
        ? "/admin/settings/website?preview=1"
        : "/admin/settings" + (website ? "/website" : "") + "?result=" + result + "#feedback";
  return new Response(null, { status: 303, headers: { ...headers, Location: origin + path } });
}
