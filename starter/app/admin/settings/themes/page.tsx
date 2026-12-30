import { notFound } from "next/navigation";
import { owner } from "../../../../lib/host.ts";
import { applyStorefrontPreset } from "../../../../lib/business-settings.ts";
import { isStorefrontPreset, storefrontPresets } from "../../../../lib/public-theme.ts";
import { publicConfig } from "../../../../lib/config.ts";
import { storage } from "../../../../lib/runtime.ts";
import { createStorage } from "../../../../lib/storage.ts";
import { renderStorePage } from "../../../store-page.tsx";
import { save } from "../publication.tsx";
import "../settings.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Theme preview · Business settings",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

export default async function ThemePreview({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const { preview, page = "home" } = query;
  if (
    Object.keys(query).some((key) => key !== "preview" && key !== "page") ||
    !isStorefrontPreset(preview) ||
    (page !== "home" && page !== "menu" && page !== "schedule")
  )
    notFound();
  const editor = await owner();
  if (!editor) notFound();
  const { settings, revision } = await editor.read();
  const live = settings.website.preset ?? "classic";
  const { label } = storefrontPresets[preview];
  const { pool } = await storage();
  const config = publicConfig(applyStorefrontPreset(settings, preview));
  const site = createStorage(pool, config);
  return (
    <>
      <aside className="owner-settings website-preview" aria-label="Theme preview controls">
        <strong>
          Private theme preview · {label} · Revision {revision}
        </strong>
        <span>Live theme · {storefrontPresets[live].label}</span>
        <a href="/admin/settings#themes">Back to storefront themes</a>
        {preview !== live && (
          <form method="post" action={save}>
            <input type="hidden" name="kind" value="preset" />
            <input type="hidden" name="preset" value={preview} />
            <input type="hidden" name="revision" value={revision} />
            <input type="hidden" name="proof" value={editor.sign("preset", revision, preview)} />
            <label className="choice">
              <input type="checkbox" name="confirm" value="yes" required />
              Apply {label} to all live pages
            </label>
            <button type="submit">Use {label}</button>
          </form>
        )}
      </aside>
      {await renderStorePage(site, page, preview)}
    </>
  );
}
