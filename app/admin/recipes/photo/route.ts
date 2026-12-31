import { dashboard } from "../../../../lib/host.ts";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    return await (await dashboard()).photo(new URL(request.url).searchParams);
  } catch {
    return new Response(null, {
      status: 503,
      headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  }
}
