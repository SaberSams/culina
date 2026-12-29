import { notFound } from "next/navigation";
import { DashboardShell } from "@sabersams/culina-dashboard";
import { owner } from "../../../../lib/host.ts";
import { draftLimit } from "../../../../lib/website.ts";
import { weekdays } from "../../../../lib/public-theme.ts";
import { Storefront } from "../../../public-shell.tsx";
import "../settings.css";

export const dynamic = "force-dynamic";
export const metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
const path = "/admin/settings/website";
const save = "/admin/settings/save";
const messages = {
  saved: "Website updated. Check the live homepage below.",
  conflict:
    "Settings changed in another tab. Compare your changes with the latest saved draft below.",
  content:
    "Check the time zone, contact details, distinct locations and profile URLs. Use 24-hour ranges without overlaps.",
  invalid: "Check all fields and confirm your choice. Your saved draft is unchanged.",
  refresh: "Saved. Check the live page before retrying.",
  unknown: "Unable to confirm the change. Reload to check the saved version before retrying.",
};
export default async function Website({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const { result, preview } = query;
  if (
    Object.keys(query).length > 1 ||
    Object.keys(query).some((k) => k !== "preview" && k !== "result") ||
    (preview !== undefined && preview !== "1") ||
    (result !== undefined && (typeof result !== "string" || !Object.hasOwn(messages, result)))
  )
    notFound();
  const editor = await owner();
  if (!editor) notFound();
  const { settings: s, revision } = await editor.read();
  const { draft, published } = s.website;
  const content = draft ?? published;
  const hidden = (kind: string) => (
    <>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="revision" value={revision} />
      <input type="hidden" name="proof" value={editor.sign(kind, revision)} />
    </>
  );
  const confirm = (kind: string, message: string, label: string) => (
    <form method="post" action={save}>
      {hidden(kind)}
      <label className="choice">
        <input type="checkbox" name="confirm" value="yes" required />
        {message}
      </label>
      <button type="submit">{label}</button>
    </form>
  );
  if (preview) {
    if (!draft) notFound();
    const pages = s.enabledModules.includes("catalog") ? s.navigation : ["home" as const];
    return (
      <>
        <aside className="owner-settings website-preview">
          <strong>Private preview · Revision {revision}</strong>
          <a href={path}>Edit saved draft</a>
          {confirm(
            "publish",
            "Make the saved draft public on the homepage",
            "Publish homepage content",
          )}
        </aside>
        <Storefront
          pages={pages}
          name={s.name}
          logo={s.branding?.logo}
          theme={{
            tokens: {
              accent: s.theme.accent,
              paper: s.branding?.paper ?? "cream",
              heading: s.branding?.heading ?? "system",
            },
          }}
          view={{
            kind: "home",
            description: draft.description,
            hero: s.branding?.hero,
            content: draft,
          }}
        />
      </>
    );
  }
  return (
    <DashboardShell
      brand={s.name}
      theme={s.theme}
      title="Website content"
      subtitle="Owner controls"
      active={path}
      links={[
        { href: "/admin/overview", label: "Overview" },
        { href: "/admin/settings", label: "Settings" },
        { href: path, label: "Website" },
      ]}
    >
      <div className="owner-settings">
        {result && (
          <div id="feedback" tabIndex={-1} role={result === "saved" ? "status" : "alert"}>
            {messages[result as keyof typeof messages]} <a href={path}>Reload editor</a>
          </div>
        )}
        <div>
          <strong>
            {published === null
              ? "Content withdrawn"
              : published
                ? "Published"
                : "Original description live"}
          </strong>{" "}
          · Revision {revision}
          <p>
            Only owners can see the saved draft. Saving replaces that draft without changing the
            live homepage.
          </p>
          <a href="/">View live homepage</a>
          {draft && <a href={path + "?preview=1"}>Preview saved draft</a>}
        </div>
        <form method="post" action={save} encType="multipart/form-data">
          {hidden("draft")}
          <input type="hidden" name="confirm" value="yes" />
          <fieldset>
            <legend>Homepage</legend>
            <label>
              Headline
              <input
                name="headline"
                required
                maxLength={100}
                defaultValue={content?.headline ?? s.name}
              />
            </label>
            <label>
              Description
              <input
                name="description"
                required
                maxLength={300}
                defaultValue={content?.description ?? s.website.description}
              />
            </label>
          </fieldset>
          <fieldset>
            <legend>Public contact and locations</legend>
            <p>
              Leave optional fields blank to hide them. These locations are separate from your stock
              records and scheduled events.
            </p>
            <div className="fields">
              <label>
                Email
                <input
                  type="email"
                  name="email"
                  maxLength={254}
                  defaultValue={content?.contact.email}
                />
              </label>
              <label>
                Phone
                <input
                  type="tel"
                  name="phone"
                  maxLength={32}
                  defaultValue={content?.contact.phone}
                />
              </label>
              <label>
                Address
                <input name="address" maxLength={300} defaultValue={content?.contact.address} />
              </label>
            </div>
            <label>
              Sales locations (up to 12, one per line, 200 characters each)
              <textarea
                name="locations"
                rows={4}
                maxLength={2450}
                defaultValue={content?.locations.join("\n")}
              />
            </label>
          </fieldset>
          <fieldset>
            <legend>Weekly hours</legend>
            <label>
              Local time zone
              <input
                name="timeZone"
                required
                maxLength={80}
                defaultValue={content?.timeZone ?? s.timeZone}
              />
            </label>
            <p id="hours-help">
              Use local time, for example 09:00-13:00, 16:00-20:00. Overnight shifts like
              20:00-02:00 split at midnight. Blank days are closed. Leave all days blank to hide
              hours.
            </p>
            <div className="fields">
              {weekdays.map((day, i) => (
                <label key={day}>
                  {day}
                  <input
                    name={day}
                    aria-describedby="hours-help"
                    maxLength={draftLimit(day)}
                    defaultValue={content?.hours
                      .filter((h) => h.day === i + 1)
                      .map((h) => h.opens + "-" + h.closes)
                      .join(", ")}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Social profiles</legend>
            <p>Use a direct HTTPS profile link without tracking parameters.</p>
            <label>
              Instagram
              <input
                type="url"
                name="instagram"
                placeholder="https://www.instagram.com/yourprofile"
                maxLength={160}
                defaultValue={content?.social.instagram}
              />
            </label>
            <label>
              Facebook
              <input
                type="url"
                name="facebook"
                placeholder="https://www.facebook.com/yourprofile"
                maxLength={160}
                defaultValue={content?.social.facebook}
              />
            </label>
          </fieldset>
          <button type="submit">Save draft and preview</button>
        </form>
        {published !== null && (
          <section>
            <h2>Withdraw public content</h2>
            <p>
              Hide the custom headline, description, contacts, hours, locations and social links.
              Branding, menu and schedule stay live.
            </p>
            {confirm(
              "withdraw",
              "Hide this content and keep the saved draft",
              "Withdraw homepage content",
            )}
          </section>
        )}
      </div>
    </DashboardShell>
  );
}
