import { notFound } from "next/navigation";
import { DashboardPanel, DashboardShell } from "@sabersams/culina-dashboard";
import { moduleRegistry, moduleIds } from "@sabersams/culina-admin/registry";
import { owner } from "../../../lib/host.ts";
import { frameworkVersion } from "../../../lib/version.ts";
import "./settings.css";

export const dynamic = "force-dynamic";
const messages = {
  saved: "Changes saved. Current values are shown below.",
  refresh: "Saved. Reload to check the latest values before editing again.",
  conflict:
    "Another edit or an existing account conflicts with this form. Review the latest values below before trying again.",
  last: "Keep at least one active owner. Promote another active account first.",
  invalid:
    "Check the required fields, GitHub ID, locale, time zone and contact details. Confirm your change before saving.",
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
  function hidden(kind: string, version: number, target = "") {
    return (
      <>
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="revision" value={version} />
        <input type="hidden" name="proof" value={editor!.sign(kind, version, target)} />
      </>
    );
  }
  function submit(label: string) {
    return (
      <>
        <label className="choice">
          <input required type="checkbox" name="confirm" value="yes" />I confirm this change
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
            {member ? "GitHub " + member.id + (member.self ? " (you)" : "") : "Add an account"}
          </legend>
          {member ? (
            <input type="hidden" name="target" value={member.id} />
          ) : (
            <label>
              Numeric GitHub ID
              <input name="target" required inputMode="numeric" pattern="[1-9][0-9]{0,19}" />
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
          {submit(member ? "Update access" : "Grant access")}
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
          <a href="#modules">Modules</a>
          <a href="#accounts">Access</a>
        </nav>
        <div id="profile">
          <DashboardPanel title="Business profile">
            <form method="post" action={path + "/save"}>
              <p>The name, description and accent appear on your public website.</p>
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
                  Website description
                  <input
                    required
                    name="description"
                    maxLength={300}
                    defaultValue={s.website.description}
                  />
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
                  Accent
                  <input type="color" name="accent" defaultValue={s.theme.accent} />
                </label>
                <label>
                  Sidebar
                  <input type="color" name="sidebar" defaultValue={s.theme.sidebar} />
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
              {submit("Save profile")}
            </form>
          </DashboardPanel>
        </div>
        <div id="modules">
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
              {submit("Save modules")}
            </form>
          </DashboardPanel>
        </div>
        <div id="accounts">
          <DashboardPanel title="User access">
            <p>
              Verify the numeric GitHub ID before granting access. Owners can change all settings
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
