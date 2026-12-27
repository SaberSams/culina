import { createElement as h } from "react";
import { notFound } from "next/navigation";
import { dashboard } from "../../../host.mjs";
import { dispatch, saveFixtureRecipe } from "../actions.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function Page({ params, searchParams }) {
  const { module } = await params;
  const page = await dashboard.page(module, await searchParams, dispatch);
  if (!page) notFound();
  return h(
    "div",
    null,
    page,
    h("form", { action: saveFixtureRecipe }, h("button", { type: "submit" }, "Fixture action")),
  );
}
