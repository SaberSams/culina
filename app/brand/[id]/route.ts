import { storage } from "../../../lib/runtime.ts";
import { publicImage } from "../../../lib/brand-images.ts";
import { assetPath } from "../../../lib/public-theme.ts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  };
  const missing = () => new Response(null, { status: 404, headers });
  try {
    const { id } = await params;
    const url = new URL(request.url);
    if (url.search || url.pathname !== assetPath(id)) return missing();
    const { pool } = await storage();
    const bytes = await publicImage(pool, id);
    return bytes
      ? new Response(bytes, { headers: { ...headers, "Content-Type": "image/webp" } })
      : missing();
  } catch {
    return missing();
  }
}
