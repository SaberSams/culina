import { notFound } from "next/navigation";
import { dashboard } from "../../../lib/host.ts";
import { dispatch } from "../actions.ts";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ module: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const page = await (await dashboard()).page((await params).module, await searchParams, dispatch);
  if (!page) notFound();
  return (
    <>
      {page}
      <div className="admin-exit">
        <a href="/">Storefront</a>
        <form method="post" action="/auth/logout">
          <button type="submit">Sign out</button>
        </form>
      </div>
    </>
  );
}
