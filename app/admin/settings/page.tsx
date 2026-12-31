import { assetPath, storefrontPresets } from "../../../lib/public-theme.ts";
import { notFound } from "next/navigation";
import { DashboardPanel, DashboardShell } from "../../../lib/dashboard/index.ts";
import { moduleRegistry, moduleIds } from "../../../lib/admin/registry.ts";
import { owner } from "../../../lib/host.ts";
import { frameworkVersion } from "../../../lib/version.ts";
import "./settings.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Business settings · Dashboard" };
const messages = {
  image:
    "Use a single PNG or JPEG up to 2 MiB, 4096 pixels per side and 8 million pixels total. Provide a short description instead of a filename.",
  saved: "Changes saved. Current values are shown below.",
  refresh: "Saved. Reload to check the latest values before editing again.",
  conflict:
    "Another edit or an existing account conflicts with this form. Review the latest values below before trying again.",
  last: "Keep at least one active owner. Promote another active account first.",
  invalid:
    "Check the required fields, Neon Auth user ID, locale, time zone and contact details. Confirm your change before saving.",
  modules: "Overview is required. Choose only listed modules, once each.",
  unknown: "Unable to confirm the change. Reload and check the saved values before retrying.",
};
const path = "/admin/settings";

export default async function Settings({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const result = query.result;
  if (
    Object.keys(query).some((k) => k !== "result") ||
    (result !== undefined && (typeof result !== "string" || !Object.hasOwn(messages, result)))
  )
    notFound();
  const editor = await owner();
  if (!editor) notFound();
  const { settings: s, revision, accessRevision, members, healthy } = await editor.read();
  const currentPreset = s.website.preset ?? "classic";
  function hidden(kind: string, version: number, target = "") {
    return (
      <>
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="revision" value={version} />
        <input type="hidden" name="proof" value={editor!.sign(kind, version, target)} />
      </>
    );
  }
  function submit(label: string, subject: string) {
    return (
      <>
        <label className="choice">
          <input required type="checkbox" name="confirm" value="yes" />
          Confirm {subject}
        </label>
        <button type="submit">{label}</button>
      </>
    );
  }
  function account(member?: (typeof members)[number]) {
    return (
      <form method="post" action={path + "/save"} key={member?.id ?? "add"}>
        {hidden(member ? "access" : "add", accessRevision, member?.id)}
        <fieldset>
          <legend>
            {member ? member.identity + (member.self ? " (you)" : "") : "Add an account"}
          </legend>
          {member ? (
            <input type="hidden" name="target" value={member.id} />
          ) : (
            <label>
              Neon Auth user ID
              <input
                name="target"
                required
                autoComplete="off"
                maxLength={36}
                placeholder="User UUID from Neon Auth"
              />
            </label>
          )}
          <label>
            Account role
            <select name="targetRole" defaultValue={member?.role ?? "employee"}>
              <option value="employee">Employee</option>
              <option value="manager">Manager</option>
              <option value="owner">Owner</option>
            </select>
          </label>
          {member ? (
            <label>
              Access
              <select name="status" defaultValue={member.active ? "active" : "inactive"}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
          ) : (
            <input type="hidden" name="status" value="active" />
          )}
          {member
            ? submit(
                "Update access for " + member.identity,
                "access changes for " + member.identity,
              )
            : submit("Grant access", "new account access")}
        </fieldset>
      </form>
    );
  }
  return (
    <DashboardShell
      brand={s.name}
      theme={s.theme}
      title="Business settings"
      subtitle="Owner controls"
      active={path}
      links={[
        { label: "Overview", href: "/admin/overview" },
        { label: "Settings", href: path },
      ]}
    >
      <div className="owner-settings">
        {result && (
          <div id="feedback" tabIndex={-1} role={result === "saved" ? "status" : "alert"}>
            {messages[result as keyof typeof messages]} <a href={path}>Reload settings</a>
          </div>
        )}
        <p>
          Installation ·{" "}
          {healthy ? "Required stores ready" : "Storage check failed. Contact support."} · Culina{" "}
          {frameworkVersion} · Revision {revision}
        </p>
        <nav aria-label="Settings sections">
          <a href="#profile">Business</a>
          <a href="/admin/setup">Guided setup</a>
          <a href="/admin/settings/website">Website content</a>
          {s.enabledModules.includes("catalog") && (
            <a href="/admin/settings/pages">Menu and schedule</a>
          )}
          <a href="#themes">Storefront themes</a>
          <a href="#branding">Branding</a>
          <a href="#modules">Modules</a>
          <a href="#accounts">Access</a>
        </nav>
        <div id="profile" tabIndex={-1}>
          <DashboardPanel title="Business profile">
            <form method="post" action={path + "/save"}>
              <p>
                The name and colors go live when saved. Manage public contact details and hours in
                Website content.
              </p>
              {hidden("profile", revision)}
              <div className="fields">
                <label>
                  Business name
                  <input name="name" required maxLength={100} defaultValue={s.name} />
                </label>
                <label>
                  Business type
                  <select name="businessType" defaultValue={s.businessType}>
                    {["bakery", "cafe", "food-truck", "market-vendor", "restaurant", "other"].map(
                      (v) => (
                        <option key={v} value={v}>
                          {v.replace("-", " ")}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <label>
                  Locale (en-US)
                  <input required name="locale" maxLength={40} defaultValue={s.locale} />
                </label>
                <label>
                  Time zone (America/Los_Angeles)
                  <input required name="timeZone" defaultValue={s.timeZone} />
                </label>
                <label>
                  Preferred units
                  <select name="preferredUnits" defaultValue={s.preferredUnits}>
                    <option value="metric">Metric</option>
                    <option value="us-customary">US customary</option>
                  </select>
                </label>
                <label>
                  Public and dashboard accent
                  <input type="color" name="accent" defaultValue={s.theme.accent} />
                </label>
                <label>
                  Dashboard sidebar
                  <input type="color" name="sidebar" defaultValue={s.theme.sidebar} />
                </label>
                <label>
                  Website background
                  <select name="paper" defaultValue={s.branding?.paper ?? "cream"}>
                    <option value="cream">Cream</option>
                    <option value="white">White</option>
                  </select>
                </label>
                <label>
                  Website heading font
                  <select name="heading" defaultValue={s.branding?.heading ?? "system"}>
                    <option value="system">System sans serif</option>
                    <option value="serif">Georgia or serif</option>
                  </select>
                </label>
                <label>
                  Email
                  <input type="email" name="email" maxLength={254} defaultValue={s.contact.email} />
                </label>
                <label>
                  Phone
                  <input type="tel" name="phone" maxLength={32} defaultValue={s.contact.phone} />
                </label>
                <label>
                  Address
                  <input name="address" maxLength={300} defaultValue={s.contact.address} />
                </label>
              </div>
              {submit("Save profile", "business profile changes")}
            </form>
          </DashboardPanel>
        </div>
        <div id="themes" tabIndex={-1}>
          <DashboardPanel title="Storefront themes">
            <p>
              <strong>Live theme · {storefrontPresets[currentPreset].label}</strong>
            </p>
            <p>
              Preview any layout with your published content. Switching keeps your business type,
              colors, background, heading font and images. Choose Classic to restore the original
              layout.
            </p>
            <div className="fields">
              {Object.entries(storefrontPresets).map(([id, theme]) => (
                <a className="theme-choice" key={id} href={"/admin/settings/themes?preview=" + id}>
                  <strong>Preview {theme.label}</strong>
                  <span>{theme.description}</span>
                </a>
              ))}
            </div>
          </DashboardPanel>
        </div>
        <div id="branding" tabIndex={-1}>
          <DashboardPanel title="Public images">
            <p>
              Confirmed uploads go live immediately. Use a PNG or JPEG up to 2 MiB, 4096 pixels per
              side and 8 million pixels total. Save each image separately.
            </p>
            <div className="fields">
              {(["logo", "hero"] as const).map((slot) => {
                const current = s.branding?.[slot];
                const label = slot === "logo" ? "Website logo" : "Homepage image";
                return (
                  <section key={slot} className="brand-editor" aria-labelledby={"brand-" + slot}>
                    <h3 id={"brand-" + slot}>{label}</h3>
                    {current ? (
                      <img src={assetPath(current.id)} alt={current.alt} />
                    ) : (
                      <p>No image published.</p>
                    )}
                    <form method="post" encType="multipart/form-data" action={path + "/save"}>
                      {hidden(slot, revision)}
                      <label>
                        {label} file
                        <input type="file" name="image" required accept="image/jpeg,image/png" />
                      </label>
                      <label>
                        Alternative text for {label.toLowerCase()}
                        <input
                          name="alt"
                          required
                          maxLength={160}
                          placeholder={
                            slot === "logo"
                              ? "Wheat stalk in a blue circle"
                              : "Fresh rolls on a cooling rack"
                          }
                        />
                      </label>
                      {submit(
                        (current ? "Replace " : "Publish ") + label.toLowerCase(),
                        label.toLowerCase() + " publication",
                      )}
                    </form>
                    {current && (
                      <form method="post" action={path + "/save"}>
                        {hidden("remove-" + slot, revision)}
                        {submit("Remove " + label.toLowerCase(), label.toLowerCase() + " removal")}
                      </form>
                    )}
                  </section>
                );
              })}
            </div>
          </DashboardPanel>
        </div>
        <div id="modules" tabIndex={-1}>
          <DashboardPanel title="Modules">
            <p>
              Overview is required. Hiding a module blocks its screens and commands but keeps data
              and history. Production still uses catalog and costing records for batch planning.
              Catalog controls public menu and schedule visibility. Turning it back on can restore
              approved listings.
            </p>
            <form method="post" action={path + "/save"}>
              {hidden("modules", revision)}
              <input type="hidden" name="overview" value="on" />
              {moduleIds.map((id) => (
                <label className="choice" key={id}>
                  <input
                    type="checkbox"
                    name={id}
                    disabled={id === "overview"}
                    defaultChecked={s.enabledModules.includes(id)}
                  />
                  {moduleRegistry[id].label}
                </label>
              ))}
              {submit("Save modules", "module changes")}
            </form>
          </DashboardPanel>
        </div>
        <div id="accounts" tabIndex={-1}>
          <DashboardPanel title="User access">
            <p>
              Verify the Neon Auth user ID before granting access. Owners can change all settings
              and accounts. Managers and employees have read-only access to permitted screens.
              Removing your own access takes effect immediately. Keep one active owner.
            </p>
            <div className="fields">
              {members.map(account)}
              {account()}
            </div>
          </DashboardPanel>
        </div>
      </div>
    </DashboardShell>
  );
}
