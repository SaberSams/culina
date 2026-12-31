import { SignOut } from "../sign-in/account.tsx";
import { exampleMode } from "../../../lib/deployment.mjs";
import { notFound } from "next/navigation";
import { isModule, moduleRegistry } from "../../../lib/admin/registry.ts";
import { dashboard } from "../../../lib/host.ts";
import { frameworkVersion } from "../../../lib/version.ts";
import { dispatch } from "../actions.ts";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function generateMetadata({ params }: { params: Promise<{ module: string }> }) {
  const { module } = await params;
  return { title: isModule(module) ? moduleRegistry[module].label + " · Dashboard" : "Dashboard" };
}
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
        <small>{`Culina ${frameworkVersion}`}</small>
        <a href="/">Storefront</a>
        {!exampleMode() && <SignOut />}
      </div>
    </>
  );
}
