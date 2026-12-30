import { readFileSync } from "node:fs";
import { deployLink, manifest, neonConsent } from "./providers.mjs";

export const style = readFileSync(new URL("style.css", import.meta.url), "utf8");
const escape = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const mark =
  '<svg aria-hidden="true" width="38" height="38" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M20 35V16 M20 17Q11 9 20 3Q29 9 20 17ZM20 24Q8 24 6 12Q18 12 20 24ZM20 24Q32 24 34 12Q22 12 20 24ZM20 34Q9 34 6 24Q15 24 20 34ZM20 34Q31 34 34 24Q25 24 20 34Z"/></svg>';
const welcome = `<h1>Open your own<br />storefront.</h1>
  <p>Publish your menu and market dates. Keep recipes, inventory and costs in a private dashboard.</p>
  <form method="post" action="/start">
    <button name="action" value="start" class="deploy"><svg aria-hidden="true" width="20" height="18" viewBox="0 0 20 18"><path fill="currentColor" d="M10 0 20 18H0Z"/></svg>Deploy with Vercel</button>
  </form>
  <p class="note">Choose a personal GitHub account and keep the suggested project name. After deployment, continue back to Culina. Hosting and database charges may apply.</p>`;
const steps = [
  ["Connect GitHub & Vercel", "Create a new site in your own account."],
  ["Choose a Neon database", "Start fresh or use an empty database."],
  ["Sign in with GitHub", "Only the repository owner can finish setup."],
  ["Make it yours", "Choose Bakery or another business type, then add your branding."],
];
function progress(step) {
  const position = ["neon", "organization", "database"].includes(step)
    ? 1
    : ["clone", "vercel"].includes(step)
      ? 0
      : 2;
  return `<aside aria-labelledby="progress"><h2 id="progress">${step ? "Your progress" : "How it works"}</h2><ol>${steps
    .map(
      ([label, detail], i) =>
        `<li ${step && i === position ? 'aria-current="step"' : ""}><b aria-hidden="true">${step && i < position ? "✓" : i + 1}</b><div><strong>${label}</strong><span>${detail}</span></div></li>`,
    )
    .join("")}</ol></aside>`;
}

function content(config, flow) {
  if (!flow) return welcome;
  const { step, state, job } = flow;
  const proof = `<input type="hidden" name="proof" value="${state}"/>`;
  const next = (label, extra = "") =>
    `<form method="post" action="/next">${proof}${extra}<button name="action" value="${step}">${label}</button></form>`;
  const option = (p) =>
    `<option value="${escape(p.id)}">${escape(p.name)} · ${escape(p.id)}</option>`;
  const link = (href, label) => `<a class="button" href="${escape(href)}">${label}</a>`;
  switch (step) {
    case "clone":
      return `<h1>Connect GitHub</h1><p>Finish creating <strong>${flow.site}</strong> in Vercel and continue back to Culina. Keep this browser open.</p>${link(deployLink(config, flow), "Return to Vercel")}`;
    case "vercel":
      return `<h1>Connect your site</h1><p>Give Culina access to <strong>${flow.site}</strong> only. We’ll check the GitHub connection and prepare your website.</p>${link("https://vercel.com/integrations/" + config.vercel.slug + "/new?state=" + state, "Allow access on Vercel")}`;
    case "neon":
      return `<h1>Connect Neon</h1><p>Your site is <strong>${job.host}</strong>. Allow Culina to list your Neon projects and create a database if you choose one.</p>${link(neonConsent(config, state), "Continue to Neon")}`;
    case "organization":
      return `<h1>Choose a workspace</h1>${next("Show databases", `<label>Neon organization<select name="choice" required>${flow.orgs.map(option).join("")}</select></label>`)}`;
    case "database":
      return `<h1>Choose a database</h1><p>Use a dedicated, empty project in <strong>${escape(flow.orgName)}</strong>. Existing sites and databases with business records need a separate migration.</p>
      ${next("Continue", `<label>Neon project<select name="choice" required><option value="new">Create a new project</option>${flow.projects.map(option).join("")}</select></label>`)}
      <p class="note">We use the default branch and the neondb database. New projects may incur charges. Nothing is created in Neon until you confirm.</p>`;
    case "github":
      return `<h1>Set up sign-in</h1><p>Use <strong>@${job.account}</strong> to approve a private GitHub App for your site. Keep the suggested name. No repository permissions are requested.</p>
      <form method="post" action="https://github.com/settings/apps/new?state=${state}"><input type="hidden" name="manifest" value="${escape(JSON.stringify(manifest(config, job)))}"><button>Continue with GitHub</button></form>`;
    case "confirm":
      return `<h1>Check your setup</h1><dl>
      <dt>Owner</dt><dd>@${job.account}</dd><dt>Website</dt><dd>${job.host}</dd>
      <dt>Neon · ${escape(flow.orgName)}</dt><dd>${job.project ? escape(flow.projectName) + " · " + job.project + " / " + job.branch : "Create " + flow.site + " (PostgreSQL 17)"}</dd></dl>
      <p>We’ll prepare an empty database, configure sign-in and deploy the site to Production. Provider charges may apply.</p>
      ${next("Set up my website", '<label class="agree"><input type="checkbox" required name="choice" value="confirm">I control this new site and approve the database and deployment.</label>')}`;
    case "working":
    case "building":
      return `<h1>${step === "building" ? "Building your site" : job.deployment ? "Preparing sign-in" : "Preparing your site"}</h1><p role="status">This can take a few minutes. This page will update automatically.</p><a class="quiet" href="/">Check progress</a>`;
    case "authorize":
      return `<h1>Your site is built</h1><p>Start a 15-minute window to sign in as <strong>@${job.account}</strong>. Finish within 10 minutes of opening GitHub.</p>${next("Authorize my sign-in")}`;
    case "ready":
      return `<h1>Make it yours</h1><p>Sign in on <strong>${job.host}</strong> to choose your business type, customize the website and open the dashboard.</p>${link("https://" + job.host + "/auth/login", "Sign in with GitHub")}`;
    case "status":
      return `<h1>Check your build</h1><p>We couldn’t confirm this deployment. Review the Production build in Vercel. No new deployment will be created by checking again.</p>${next("Check again")}`;
    case "uncertain":
      return "<h1>Check Neon first</h1><p>We couldn’t confirm whether Neon created the project. Check your projects before starting over to avoid a duplicate.</p>";
    case "paused":
      return `<h1>Setup paused</h1><p>${
        {
          database: "Check that Neon has a writable default branch.",
          settings: "Check that Culina can manage this project’s Production settings.",
          prepare:
            "Check that Neon allows password connections and this database was empty when you started.",
          deploy: "Check the deployment in Vercel before retrying.",
          authorize:
            "Verify the new Production deployment is live and your owner sign-in is still pending.",
        }[flow.stage] ?? "Check the original project and provider access."
      } Keep the same project and database.</p>${next("Retry this step")}`;
    default:
      return '<h1>Setup stopped</h1><p>We couldn’t verify this step. Return to the browser that started setup and check the account you chose.</p><a href="/" class="button">Return to Culina</a>';
  }
}
export function page(config, flow) {
  const waiting = ["working", "building"].includes(flow?.step);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    ${waiting ? '<meta http-equiv="refresh" content="5;url=/">' : ""}
    <title>Set up your website · Culina</title><link rel="stylesheet" href="/style.css"></head>
    <body><header>${mark}Culina</header><main class="storefront"><section>${content(config, flow)}
    ${flow && !["working", "blocked", "ready"].includes(flow.step) ? `<form method="post" action="/cancel"><input type="hidden" name="proof" value="${flow.state}"><button class="quiet">End session and keep resources</button></form>` : ""}</section>
    ${progress(flow?.step === "blocked" ? null : flow?.step)}</main></body></html>`;
}
