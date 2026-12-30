// The browser sees consent URLs and display names. Provider credentials never enter the clone.
const vercelToken = "https://api.vercel.com/v2/oauth/access_token";
const neonHost = "https://console.neon.tech/api/v2";
const id = /^[a-z0-9][a-z0-9-]{0,99}$/;
const sha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

export function requireMatch(condition) {
  if (!condition) throw Error("Provider verification failed");
}

async function json(send, url, init) {
  const response = await send(url, {
    ...init,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  requireMatch(response.ok);
  const data = await response.json();
  requireMatch(data && !data.error && !data.failed?.length);
  return data;
}

function exchange(send, url, client, values) {
  return json(send, url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, ...values }),
  });
}

export function deployLink(config, flow) {
  requireMatch(sha.test(config.revision));
  const target = new URL("https://vercel.com/new/clone");
  target.search = new URLSearchParams({
    "repository-url": "https://github.com/SaberSams/culina/tree/" + config.revision,
    "project-name": flow.site,
    "repository-name": flow.site,
    "developer-id": config.vercel.id,
    "redirect-url": config.origin + "/return/" + flow.state,
  });
  return target.href;
}

// Hints from the Deploy Button are untrusted until verified against the Vercel API.
export function cloneDetails(params, site) {
  for (const key of ["project-name", "deployment-url", "repository-url"])
    requireMatch(params.getAll(key).length === 1);
  const repo = /^https:\/\/github\.com\/([a-zA-Z0-9-]{1,39})\/([a-zA-Z0-9._-]{1,100})\/?$/.exec(
    params.get("repository-url"),
  );
  const host = /^(?:https:\/\/)?([a-z0-9-]{1,63}\.vercel\.app)\/?$/.exec(
    params.get("deployment-url"),
  );
  requireMatch(params.get("project-name") === site && repo && host);
  return { account: repo[1], repoName: repo[2], host: host[1] };
}

export async function vercelConsent(send, config, code) {
  const grant = await exchange(send, vercelToken, config.vercel, {
    code,
    redirect_uri: config.origin + "/vercel",
  });
  requireMatch(
    /^team_[a-zA-Z0-9]+$/.test(grant.team_id) &&
      /^icfg_[a-zA-Z0-9]+$/.test(grant.installation_id) &&
      grant.user_id,
  );
  const access = await exchange(send, vercelToken, config.vercel, {
    grant_type: "client_credentials",
    installation_id: grant.installation_id,
  });
  requireMatch(
    access.installation_id === grant.installation_id &&
      access.team_id === grant.team_id &&
      access.access_token &&
      access.expires_in > 0 &&
      access.expires_in <= 3600,
  );
  return {
    token: access.access_token,
    accountId: grant.team_id,
    integration: grant.installation_id,
    user: grant.user_id,
  };
}

function api(send, url, token, method, body) {
  return json(send, url, {
    method,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
}

export function vercel(send, access, path, method = "GET", body) {
  return api(
    send,
    "https://api.vercel.com/" +
      path +
      (path.includes("?") ? "&" : "?") +
      "teamId=" +
      access.accountId,
    access.token,
    method,
    body,
  );
}

export async function verifyProject(send, job) {
  const { access, site, account, repoName, host, started } = job;
  const app = await vercel(send, access, "v9/projects/" + site);
  const live =
    app.targets?.production ?? app.latestDeployments?.find((d) => d.target === "production");
  const commit = live?.gitSource?.sha ?? live?.meta?.githubCommitSha;
  const link = app.link;
  requireMatch(
    /^prj_[a-zA-Z0-9]+$/.test(app.id) &&
      app.accountId === access.accountId &&
      app.name === site &&
      app.createdAt >= started - 60000 &&
      app.autoExposeSystemEnvs !== false &&
      link?.type === "github" &&
      link.org === account &&
      link.repo === repoName &&
      /^[1-9][0-9]{0,19}$/.test(String(link.repoId)) &&
      ["main", "dev"].includes(link.productionBranch) &&
      live?.readyState === "READY" &&
      live.target === "production" &&
      Array.isArray(live.alias) &&
      live.alias.includes(host) &&
      sha.test(commit) &&
      /^dpl_[a-zA-Z0-9]+$/.test(live.id),
  );
  if (job.target) {
    const previous = job.target;
    requireMatch(
      app.id === previous.id &&
        String(link.repoId) === previous.repo &&
        link.productionBranch === previous.ref &&
        commit === previous.sha &&
        live.id === (job.deployment ?? previous.initial) &&
        (!app.rootDirectory || app.rootDirectory === "starter"),
    );
  } else {
    requireMatch(!app.rootDirectory);
    const list = await vercel(send, access, "v10/projects/" + app.id + "/env?decrypt=false");
    requireMatch(!list.pagination?.next && (list.envs ?? list).length === 0);
  }
  return {
    id: app.id,
    repo: String(link.repoId),
    ref: link.productionBranch,
    sha: commit,
    initial: live.id,
  };
}

export function neonConsent(config, state) {
  const url = new URL("https://oauth2.neon.tech/oauth2/auth");
  url.search = new URLSearchParams({
    client_id: config.neon.id,
    redirect_uri: config.origin + "/neon",
    response_type: "code",
    state,
    scope: "urn:neoncloud:orgs:read urn:neoncloud:projects:read urn:neoncloud:projects:create",
  });
  return url.href;
}

export function neon(send, token, path, body) {
  return api(send, neonHost + path, token, body ? "POST" : "GET", body);
}

export async function neonAccess(send, config, code) {
  const { access_token: token } = await exchange(
    send,
    "https://oauth2.neon.tech/oauth2/token",
    config.neon,
    {
      code,
      grant_type: "authorization_code",
      redirect_uri: config.origin + "/neon",
    },
  );
  requireMatch(token);
  const { organizations } = await neon(send, token, "/users/me/organizations");
  const orgs = organizations
    .filter((org) => id.test(org.id) && typeof org.name === "string")
    .map(({ id, name }) => ({ id, name }));
  requireMatch(orgs.length);
  return { token, orgs };
}

export async function projects(send, token, org) {
  requireMatch(id.test(org));
  const data = await neon(send, token, "/projects?org_id=" + org + "&limit=100");
  return data.projects
    .filter((p) => p.org_id === org && id.test(p.id) && typeof p.name === "string")
    .map(({ id, name }) => ({ id, name }));
}

export async function defaultBranch(send, token, project) {
  requireMatch(id.test(project));
  const { branches } = await neon(send, token, "/projects/" + project + "/branches");
  const matches = branches.filter((b) => b.default === true);
  requireMatch(
    matches.length === 1 &&
      /^br-[a-z0-9-]+$/.test(matches[0].id) &&
      matches[0].project_id === project,
  );
  return matches[0].id;
}

export function manifest(config, job) {
  const origin = "https://" + job.host;
  return {
    name: job.site,
    url: origin,
    redirect_url: config.origin + "/github",
    callback_urls: [origin + "/auth/callback"],
    public: false,
    hook_attributes: { url: origin + "/auth/disabled-webhook", active: false },
    default_permissions: {},
    default_events: [],
  };
}

export async function githubApp(send, job, code) {
  requireMatch(/^[a-zA-Z0-9_-]{10,256}$/.test(code));
  const app = await json(send, "https://api.github.com/app-manifests/" + code + "/conversions", {
    method: "POST",
    headers: { Accept: "application/vnd.github+json", "User-Agent": "Culina-installer" },
  });
  // Private key and webhook secret are intentionally discarded. The pinned subject
  // comes from GitHub's conversion response, never from a name or ID in the form.
  requireMatch(
    app.owner?.type === "User" &&
      app.owner.login === job.account &&
      Number.isSafeInteger(app.owner.id) &&
      app.owner.id > 0 &&
      (app.external_url === "https://" + job.host ||
        app.external_url === "https://" + job.host + "/") &&
      app.name === job.site &&
      /^Iv[\w.]{6,100}$/.test(app.client_id) &&
      typeof app.client_secret === "string" &&
      app.client_secret.length >= 20,
  );
  return { owner: String(app.owner.id), client: app.client_id, secret: app.client_secret };
}
