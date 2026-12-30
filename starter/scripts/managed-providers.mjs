import { createHash, randomBytes } from "node:crypto";
import { hosted, integrationKey } from "../lib/deployment.mjs";
import { neonDirect, checkNeonLogin } from "../lib/neon.mjs";

const operations = ["check", "install", "connect-existing", "authorize-owner", "upgrade"];
const runtime = ["CULINA_INSTALLATION_ID", "SESSION_KEY", "DATABASE_URL"];
const oauth = ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"];
const digest = (...values) => createHash("sha256").update(JSON.stringify(values)).digest("hex");

function target(env) {
  const neon =
    /^(?:https:\/\/console\.neon\.tech\/app\/projects\/)?([a-z0-9-]+)\/(?:branches\/)?(br-[a-z0-9-]+)\/?$/.exec(
      env.CULINA_NEON_BRANCH,
    );
  const vercel = /^https:\/\/vercel\.com\/([a-z0-9-]+)\/([a-z0-9_-]+)\/?$/.exec(
    env.CULINA_VERCEL_PROJECT,
  );
  const database = env.CULINA_DATABASE || "neondb";
  const repo = env.GITHUB_REPOSITORY_ID;
  const owner = env.GITHUB_ACTOR_ID;
  const operation = env.CULINA_OPERATION;
  if (
    !neon ||
    !vercel ||
    hosted() ||
    env.GITHUB_ACTIONS !== "true" ||
    env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
    env.GITHUB_RUN_ATTEMPT !== "1" ||
    !["refs/heads/dev", "refs/heads/main"].includes(env.GITHUB_REF) ||
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(env.GITHUB_SHA) ||
    !/^[1-9][0-9]{0,19}$/.test(repo) ||
    !/^[1-9][0-9]{0,19}$/.test(owner) ||
    owner !== (env.CULINA_OWNER_ID || env.GITHUB_REPOSITORY_OWNER_ID) ||
    !operations.includes(operation) ||
    !/^[a-zA-Z_][a-zA-Z0-9_-]{0,62}$/.test(database) ||
    !env.CULINA_NEON_API_KEY ||
    !env.CULINA_VERCEL_TOKEN
  )
    throw Error();
  return {
    operation,
    database,
    owner,
    repo,
    project: neon[1],
    branch: neon[2],
    team: vercel[1],
    site: vercel[2],
  };
}

async function request(send, url, token, body) {
  const response = await send(url, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(20000),
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw Error();
  const result = await response.json();
  if (!result || result.error || result.failed?.length) throw Error();
  return result;
}

// Only provider-issued direct connections for the explicitly selected branch.
// Some connection_uri responses omit sslmode. Always force certificate validation.
async function connection(send, token, selection, role) {
  const url = new URL(
    "https://console.neon.tech/api/v2/projects/" + selection.project + "/connection_uri",
  );
  url.search = new URLSearchParams({
    branch_id: selection.branch,
    database_name: selection.database,
    role_name: role,
    pooled: "false",
  }).toString();
  const { uri } = await request(send, url.href, token);
  if (typeof uri !== "string" || /\s/.test(uri) || !URL.canParse(uri)) throw Error();
  const raw = new URL(uri);
  if (!raw.searchParams.has("sslmode")) raw.searchParams.set("sslmode", "verify-full");
  const direct = neonDirect(raw.href, "DATABASE_URL_UNPOOLED");
  if (direct.username !== role || direct.pathname !== "/" + selection.database) throw Error();
  return direct;
}

const operatorOnly = [
  "OWNER_GITHUB_ID",
  "ALLOW_SYNTHETIC_SEED",
  "CULINA_DEV_ACCENT",
  "CULINA_NEON_PREFIX",
];

// Read metadata only. Sensitive values cannot be read back, so recognize our
// own writes by their project/installation fingerprint and never upsert.
function inventory(response, prefix, integration) {
  const entries = Array.isArray(response) ? response : response.envs;
  if (!Array.isArray(entries) || response.pagination?.next) throw Error();
  const seen = new Map();
  for (const row of entries) {
    const { key, target } = row;
    if (typeof key !== "string" || !Array.isArray(target)) throw Error();
    if (!target.includes("production") && !target.includes("preview")) continue;
    if (operatorOnly.includes(key)) throw Error();
    if (!runtime.includes(key) && !oauth.includes(key)) {
      if (integrationKey.test(key)) throw Error();
      continue;
    }
    if (
      target.length !== 1 ||
      target[0] !== "production" ||
      row.gitBranch ||
      row.customEnvironmentIds?.length ||
      seen.has(key)
    )
      throw Error();
    if (
      runtime.includes(key) &&
      (row.type !== "sensitive" ||
        (row.configurationId && row.configurationId !== integration) ||
        !row.comment?.startsWith(prefix))
    )
      throw Error();
    seen.set(key, row);
  }
  if (!oauth.every((name) => seen.has(name))) throw Error();
  // We write the connection last. Missing earlier entries after that point
  // indicate a removed secret, not an interrupted initial installation.
  if (seen.has("DATABASE_URL") && !runtime.every((name) => seen.has(name))) throw Error();
  return seen;
}

const guidance = {
  inputs:
    "Start a new manual run as the pinned owner on the Production branch. Check both provider targets and environment secrets.",
  project:
    "Check the Vercel token, project URL, GitHub repository, Production branch, starter root and system variables.",
  settings:
    "Set both GitHub OAuth variables for Production only. Scope the Neon owner connection to Development only. Check for conflicting runtime settings.",
  database:
    "Verify Neon project access, writable branch and database. For an existing setup:neon installation choose connect-existing. Do not reset the database.",
  logins:
    "Check the generated Neon roles and password availability. Allow provider synchronization, then start a new run with the same settings.",
  verification:
    "Verify the original actor, database binding, role grants and installation checkpoints. Never replace membership on retry.",
  publish:
    "Check Vercel permissions and existing Production settings. Repeat the same operation after a partial write. No variables are overwritten.",
  deployment:
    "Deploy the reviewed revision to protected Production after setup. Check the deployment status and settings before authorizing.",
};

export async function runManaged(env, database, send = fetch, log = console.log) {
  const step = "inputs";
  try {
    return await manageSelection(
      target(env),
      {
        ref: env.GITHUB_REF,
        sha: env.GITHUB_SHA,
        vercelToken: env.CULINA_VERCEL_TOKEN,
        neonToken: env.CULINA_NEON_API_KEY,
      },
      database,
      send,
      log,
    );
  } catch {
    log("Culina managed setup stopped [" + step + "]. " + guidance[step]);
    return false;
  }
}

// Invoked only by isolated operators, after dispatch validation or provider consent.
export async function manageSelection(selected, credentials, database, send, log) {
  let step = "inputs";
  try {
    const { ref, sha, vercelToken, neonToken, binding } = credentials;
    const { operation, repo, project, branch, owner, site, team } = selected;
    step = "project";
    const vercel = (path, body) =>
      request(send, "https://api.vercel.com/" + path, vercelToken, body);
    const app = await vercel(
      "v9/projects/" + site + (binding ? "?teamId=" + binding.accountId : "?slug=" + team),
    );
    if (
      !/^prj_[a-zA-Z0-9]+$/.test(app.id) ||
      !/^team_[a-zA-Z0-9]+$/.test(app.accountId) ||
      app.name !== site ||
      (binding && (app.id !== binding.id || app.accountId !== binding.accountId)) ||
      app.link?.type !== "github" ||
      String(app.link.repoId) !== repo ||
      "refs/heads/" + app.link.productionBranch !== ref ||
      app.rootDirectory !== "starter" ||
      app.autoExposeSystemEnvs === false
    )
      throw Error();
    const scope = digest(
      "culina/v1",
      repo,
      app.accountId,
      app.id,
      project,
      branch,
      selected.database,
      owner,
    );
    const prefix = "Culina v1 " + scope + " ";
    const path = "v10/projects/" + app.id + "/env?teamId=" + app.accountId;
    const inspect = async () =>
      inventory(await vercel(path + "&decrypt=false"), prefix, binding?.integration);
    step = "settings";
    const before = await inspect();
    if (operation === "check") {
      step = "database";
      await connection(send, neonToken, selected, "neondb_owner");
      log(
        "Project, Production settings and Neon connection metadata verified. No database connection or writes. Choose install for an empty database or connect-existing for setup:neon.",
      );
      return true;
    }
    const provisioning = operation === "install" || operation === "connect-existing";
    if (!provisioning && !runtime.every((key) => before.has(key))) throw Error();
    if (operation === "authorize-owner") {
      step = "deployment";
      const releases = await vercel(
        "v7/deployments?target=production&limit=1&projectId=" + app.id + "&teamId=" + app.accountId,
      );
      const latest = releases.deployments[0];
      if (
        latest?.target !== "production" ||
        latest.state !== "READY" ||
        (latest.readySubstate && latest.readySubstate !== "PROMOTED") ||
        (latest.gitSource?.sha ?? latest.meta?.githubCommitSha) !== sha ||
        (binding && latest.uid !== binding.deployment && latest.id !== binding.deployment) ||
        ![...before.values()].every(
          (row) => Number(latest.createdAt) > Number(row.updatedAt ?? row.createdAt),
        )
      )
        throw Error();
    }
    log("Verified the Production project and variable scopes.");
    step = "database";
    const settings = await database(
      { ...selected, scope },
      (role) => connection(send, neonToken, selected, role),
      (stage) => {
        if (stage === "logins" || stage === "verification") step = stage;
        if (["core", "configured", "installed", "ready"].includes(stage))
          log("Database checkpoint [" + stage + "]");
      },
      (id, runtimeUrl) => {
        for (const key of runtime) {
          if (
            before.has(key) &&
            (!id || before.get(key).comment !== prefix + digest(id, runtimeUrl))
          )
            throw Error();
        }
      },
    );
    if (!provisioning) {
      log(
        operation === "authorize-owner"
          ? "Authorization issued. Start a new GitHub sign-in at /admin/sign-in and finish within 15 minutes."
          : "Upgrade verified. Redeploy the reviewed revision and verify sign-in.",
      );
      return true;
    }
    step = "publish";
    const direct = neonDirect(settings.DATABASE_URL, "DATABASE_URL_UNPOOLED");
    checkNeonLogin(direct);
    if (
      !direct.username.startsWith("culina_runtime_") ||
      direct.pathname !== "/" + selected.database
    )
      throw Error();
    const comment = prefix + digest(settings.CULINA_INSTALLATION_ID, direct.href);
    const values = {
      DATABASE_URL: direct.href,
      CULINA_INSTALLATION_ID: settings.CULINA_INSTALLATION_ID,
      SESSION_KEY: randomBytes(32).toString("hex"),
    };
    const current = await inspect();
    for (const key of runtime) {
      if (current.has(key) && current.get(key).comment !== comment) throw Error();
      if (before.has(key) && !current.has(key)) throw Error();
    }
    for (const key of runtime) {
      if (current.has(key)) continue;
      await vercel(path, {
        key,
        value: values[key],
        type: "sensitive",
        target: ["production"],
        comment,
      });
    }
    const verified = await inspect();
    if (!runtime.every((key) => verified.get(key)?.comment === comment)) throw Error();
    log(
      "Production settings verified. Redeploy the reviewed revision. For a pending owner, run authorize-owner after deployment.",
    );
    return true;
  } catch {
    // No URLs, driver messages, payloads, tokens or raw provider errors in Actions.
    log("Culina managed setup stopped [" + step + "]. " + guidance[step]);
    return false;
  }
}
