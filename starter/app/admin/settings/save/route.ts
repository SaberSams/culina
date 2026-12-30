import { canonicalOrigin } from "../../../../lib/environment.ts";
import { readOwnerForm } from "../../../../lib/upload.ts";
import { owner } from "../../../../lib/host.ts";
import { pageAction } from "../../../../lib/public-pages.ts";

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
  let section = "";
  let preview = "";
  try {
    const editor = await owner();
    if (!editor) return deny();
    const form = await readOwnerForm(request);
    const kind = form?.get("kind");
    if (kind === "draft" || kind === "publish" || kind === "withdraw") section = "/website";
    if (pageAction(kind)) section = "/pages";
    if (kind === "draft") preview = "1";
    if (kind === "pages-draft") preview = "home";
    result = form ? await editor.save(form) : "image";
  } catch {
    result = "unknown";
  }
  if (result === "denied") return deny();
  const path =
    result === "exit"
      ? "/admin"
      : "/admin/settings" +
        section +
        (preview && result === "saved" ? "?preview=" + preview : "?result=" + result + "#feedback");
  return new Response(null, { status: 303, headers: { ...headers, Location: origin + path } });
}
