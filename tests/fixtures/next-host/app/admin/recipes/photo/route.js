import { dashboard } from "../../../../host.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request) {
  return dashboard.photo(new URL(request.url).searchParams.getAll("id"));
}
