import { notFound } from "next/navigation";
import { DashboardPanel, DashboardShell } from "@sabersams/culina-dashboard";
import { moduleIds, moduleRegistry } from "@sabersams/culina-admin/registry";
import { owner } from "../../../lib/host.ts";
import { isStorefrontPreset, storefrontPresets } from "../../../lib/public-theme.ts";
import type { BusinessSettings } from "../../../lib/business-settings.ts";
import "../settings/settings.css";
import "./setup.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Guided setup · Culina", robots: { index: false, follow: false } };
const path = "/admin/setup";
const steps = {
  business: "Business details",
  theme: "Storefront theme",
  modules: "Dashboard modules",
  complete: "Dashboard",
};
const feedback = {
  conflict: "The saved settings changed. Review the current step before continuing.",
  invalid: "Check each field and confirm your choices. No changes were saved.",
  refresh: "Saved. Reload to verify the current step before continuing.",
  unknown: "We could not confirm the save. Reload to see the last saved step before trying again.",
};
const types: Record<BusinessSettings["businessType"], string> = {
  "food-truck": "Food truck",
  bakery: "Bakery",
  restaurant: "Restaurant",
  cafe: "Café",
  "market-vendor": "Market vendor",
  other: "Other",
};

function Business({ settings: s }: { settings: BusinessSettings }) {
  return (
    <>
      <p>
        Your name appears on the public site when you save. The time zone controls local market
        dates.
      </p>
      <div className="fields">
        <label>
          Business name
          <input name="name" required maxLength={100} defaultValue={s.name} />
        </label>
        <label>
          Business type
          <select name="businessType" defaultValue={s.businessType}>
            {Object.entries(types).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Time zone
          <input
            name="timeZone"
            required
            maxLength={80}
            defaultValue={s.timeZone}
            aria-describedby="zone-help"
          />
          <small id="zone-help">For example, America/Los_Angeles</small>
        </label>
        <label>
          Preferred units
          <select name="preferredUnits" defaultValue={s.preferredUnits}>
            <option value="metric">Metric</option>
            <option value="us-customary">US customary</option>
          </select>
        </label>
      </div>
    </>
  );
}

function Theme({ settings: s }: { settings: BusinessSettings }) {
  const saved =
    s.website.preset ?? (isStorefrontPreset(s.businessType) ? s.businessType : "classic");
  return (
    <>
      <p>
        Your selection goes live when saved. Your brand colors, photos and published content stay in
        place.
      </p>
      <fieldset className="setup-presets">
        <legend>Choose a layout</legend>
        <div className="fields">
          {Object.entries(storefrontPresets).map(([id, preset]) => (
            <label key={id} className="setup-preset">
              <input type="radio" required name="preset" value={id} defaultChecked={id === saved} />
              <span>
                <strong>{preset.label}</strong>
                {preset.description}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

function Modules({ settings: s }: { settings: BusinessSettings }) {
  return (
    <>
      <p>
        Overview stays on. Hiding a module keeps its records. Production can still use catalog and
        costing data.
      </p>
      <p>
        Catalog controls the public menu and schedule. Enabling it can make approved listings
        visible again.
      </p>
      <div className="fields">
        {moduleIds
          .filter((id) => id !== "overview")
          .map((id) => (
            <label key={id}>
              {moduleRegistry[id].label}
              <select name={id} defaultValue={s.enabledModules.includes(id) ? "on" : "off"}>
                <option value="on">Show</option>
                <option value="off">Hide</option>
              </select>
            </label>
          ))}
      </div>
    </>
  );
}

export default async function Setup({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const result = query.result;
  if (
    Object.keys(query).some((k) => k !== "result") ||
    (result !== undefined && (typeof result !== "string" || !Object.hasOwn(feedback, result)))
  )
    notFound();
  const editor = await owner();
  if (!editor)
    return (
      <main className="storefront">
        <h1>Set up your business</h1>
        <p>
          Ask your operator to prepare the installation and authorize your GitHub account. Keep
          database credentials in the operator shell.
        </p>
        <p>Sign in as an owner, then return here or open Guided setup in Business settings.</p>
        <a className="store-button" href="/admin/sign-in">
          Go to sign-in
        </a>
      </main>
    );
  const { revision, settings, healthy, onboarding } = await editor.read();
  const step = onboarding ?? "business";
  return (
    <DashboardShell
      brand={settings.name}
      theme={settings.theme}
      title="Guided setup"
      subtitle="Owner controls"
      active={path}
      links={[
        { label: "Overview", href: "/admin/overview" },
        { label: "Settings", href: "/admin/settings" },
        { label: "Setup", href: path },
      ]}
    >
      <div className="owner-settings guided-setup" data-step={step}>
        <ol className="setup-progress" aria-label="Setup progress">
          {Object.entries(steps).map(([id, label]) => (
            <li key={id} aria-current={id === step ? "step" : undefined}>
              {label}
            </li>
          ))}
        </ol>
        {result && (
          <div id="feedback" tabIndex={-1} role={result === "refresh" ? "status" : "alert"}>
            {feedback[result as keyof typeof feedback]} <a href={path}>Reload setup</a>
          </div>
        )}
        {!healthy ? (
          <p role="alert">
            Setup is paused. Ask your operator to verify storage before continuing.
          </p>
        ) : (
          <DashboardPanel title={step === "complete" ? "Your dashboard is ready" : steps[step]}>
            {step === "complete" ? (
              <>
                <p>
                  {settings.name} uses the{" "}
                  {storefrontPresets[settings.website.preset ?? "classic"].label} layout.
                </p>
                <p>
                  Available modules include{" "}
                  {settings.enabledModules.map((id) => moduleRegistry[id].label).join(", ")}.
                </p>
                <a href="/admin/settings#branding">Add a logo and photos</a>
                <a href="/admin/settings/website">Customize your website</a>
                <a href="/admin/settings/pages">Edit your menu and schedule</a>
                <a href="/admin/overview">Open dashboard</a>
                <a href="/admin/settings">Review business settings</a>
              </>
            ) : (
              <form action={path + "/save"} method="post">
                <p className="setup-status">Owner verified · Storage ready · Revision {revision}</p>
                <input type="hidden" name="revision" value={revision} />
                <input type="hidden" name="proof" value={editor.setupProof(step, revision)} />
                {step === "business" ? (
                  <Business settings={settings} />
                ) : step === "theme" ? (
                  <Theme settings={settings} />
                ) : (
                  <Modules settings={settings} />
                )}
                <label className="choice">
                  <input name="confirm" type="checkbox" required value="yes" />
                  Confirm {steps[step].toLowerCase()}
                </label>
                <button type="submit">
                  {step === "modules" ? "Save and finish" : "Save and continue"}
                </button>
                <p>
                  Each save updates this business for all owners. Return to Guided setup to resume.
                </p>
              </form>
            )}
          </DashboardPanel>
        )}
      </div>
    </DashboardShell>
  );
}
