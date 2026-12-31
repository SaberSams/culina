import { notFound } from "next/navigation";
import { DashboardShell } from "../../../../lib/dashboard/index.ts";
import { moduleActivation } from "../../../../lib/admin/registry.ts";
import { owner } from "../../../../lib/host.ts";
import { publicConfig } from "../../../../lib/config.ts";
import { storage } from "../../../../lib/runtime.ts";
import { createStorage } from "../../../../lib/storage.ts";
import type { PageDraft } from "../../../../lib/business-settings.ts";
import { applyPageDraft, currentPages, destinations } from "../../../../lib/public-pages.ts";
import { renderStorePage } from "../../../store-page.tsx";
import { publicationForms, save } from "../publication.tsx";
import "../settings.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Menu and schedule · Business settings",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
const path = "/admin/settings/pages";
const messages = {
  saved: "Public pages updated. Check the live site below.",
  conflict: "Settings changed in another tab. Review the current choices before saving again.",
  invalid: "Choose a listed option for each field and confirm public changes.",
  refresh: "Saved. Reload the editor and check the public pages before retrying.",
  unknown: "Unable to confirm the change. Reload the editor to check the saved revision.",
};
const orders = {
  recent: "Most recently published first",
  name: "Product name",
  category: "Category, then product name",
};
const ranges = {
  all: "All upcoming and ongoing markets",
  next: "Next market date only",
};
const selection = (pages: PageDraft) =>
  pages.navigation.filter((p) => p !== "home").join(",") || "home";

function summary(pages: PageDraft) {
  const links = destinations.find(([key]) => key === selection(pages));
  return [
    links?.[1],
    pages.navigation.includes("menu") && orders[pages.menuOrder],
    pages.navigation.includes("schedule") && ranges[pages.marketDates],
  ]
    .filter(Boolean)
    .join(" · ");
}

export default async function Pages({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const { result, preview } = query;
  if (
    Object.keys(query).length > 1 ||
    Object.keys(query).some((k) => k !== "preview" && k !== "result") ||
    (preview !== undefined && preview !== "home" && preview !== "menu" && preview !== "schedule") ||
    (result !== undefined && (typeof result !== "string" || !Object.hasOwn(messages, result)))
  )
    notFound();

  const editor = await owner();
  if (!editor) notFound();
  const { settings, revision } = await editor.read();
  if (!moduleActivation(settings.enabledModules).publicCatalog) notFound();
  const live = currentPages(settings);
  const draft = settings.website.pagesDraft;
  const choices = draft ?? live;
  const { hidden, confirm } = publicationForms(revision, editor.sign);
  if (preview) {
    if (!draft || !draft.navigation.includes(preview)) notFound();
    const { pool } = await storage();
    const site = createStorage(pool, publicConfig(applyPageDraft(settings)));
    return (
      <>
        <aside className="owner-settings website-preview" aria-label="Page preview controls">
          <strong>Private page preview · Revision {revision}</strong>
          <span>{summary(draft)}</span>
          <a href={path}>Edit page settings</a>
          {confirm(
            "pages-publish",
            "Apply these choices to the live site",
            "Publish page settings",
          )}
        </aside>
        {await renderStorePage(site, preview, true)}
      </>
    );
  }

  return (
    <DashboardShell
      brand={settings.name}
      theme={settings.theme}
      title="Menu and schedule"
      subtitle="Owner controls"
      active={path}
      links={[
        { href: "/admin/overview", label: "Overview" },
        { href: "/admin/settings", label: "Settings" },
        { href: path, label: "Public pages" },
      ]}
    >
      <div className="owner-settings">
        {result && (
          <div id="feedback" tabIndex={-1} role={result === "saved" ? "status" : "alert"}>
            {messages[result as keyof typeof messages]} <a href={path}>Reload editor</a>
          </div>
        )}
        <section>
          <h2>Live site</h2>
          <p>{summary(live)}</p>
          <a href="/">View live site</a>
          <a href="/admin/catalog">Review listings in Catalog</a>
        </section>
        <form method="post" action={save}>
          {hidden("pages-draft")}
          <input type="hidden" name="confirm" value="yes" />
          <fieldset>
            <legend>Page draft · Revision {revision}</legend>
            <p>
              Home stays visible. Hiding a page removes its links and closes its direct address.
              Showing it again restores any listings that still qualify.
            </p>
            <label>
              Public pages and link order
              <select name="destinations" defaultValue={selection(choices)}>
                {destinations.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="fields">
              <label>
                Menu order
                <select name="menuOrder" defaultValue={choices.menuOrder}>
                  {Object.entries(orders).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Dates to show
                <select name="marketDates" defaultValue={choices.marketDates}>
                  {Object.entries(ranges).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p>
              Markets use {settings.timeZone} and disappear at closing time. The next date includes
              every remaining stop on that day.
            </p>
            <p>
              Saving replaces your private draft. Publish from the preview after reviewing the
              links.
            </p>
            <button type="submit">Save page draft and preview</button>
            {draft && <a href={path + "?preview=home"}>Preview saved page settings</a>}
          </fieldset>
        </form>
        {live.navigation.length > 1 && (
          <section>
            <h2>Withdraw public pages</h2>
            <p>Keep the draft and all catalog records. The homepage stays online.</p>
            {confirm("pages-withdraw", "Hide both menu and schedule", "Withdraw public pages")}
          </section>
        )}
      </div>
    </DashboardShell>
  );
}
