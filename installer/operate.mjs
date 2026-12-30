import { manageSelection } from "../starter/scripts/managed-providers.mjs";
import { defaultBranch, neon, requireMatch, vercel, verifyProject } from "./providers.mjs";

// This operator runs outside Next and all deployment builds. A retry can only use
// the exact project, branch, revision, application and account previously shown.
export async function operate(job, database, report, send = fetch) {
  const { access, site, target, token, auth, host } = job;
  const call = (...args) => vercel(send, access, ...args);
  const path = "v9/projects/" + target.id;
  const envPath = "v10/projects/" + target.id + "/env";
  const settings = {
    APP_ORIGIN: "https://" + host,
    GITHUB_CLIENT_ID: auth.client,
    GITHUB_CLIENT_SECRET: auth.secret,
  };
  const comment = "Culina sign-in " + auth.client + " " + target.initial;
  const readSettings = async () => {
    const list = await call(envPath + "?decrypt=false");
    requireMatch(!list.pagination?.next);
    const found = new Set();
    for (const entry of list.envs ?? list) {
      requireMatch(
        entry.target?.length === 1 &&
          entry.target[0] === "production" &&
          !entry.gitBranch &&
          !entry.customEnvironmentIds?.length &&
          entry.type === "sensitive" &&
          (!entry.configurationId || entry.configurationId === access.integration) &&
          !found.has(entry.key),
      );
      if (Object.hasOwn(settings, entry.key)) requireMatch(entry.comment === comment);
      else
        requireMatch(["DATABASE_URL", "CULINA_INSTALLATION_ID", "SESSION_KEY"].includes(entry.key));
      found.add(entry.key);
    }
    return found;
  };
  const manage = async (operation) => {
    const selected = {
      operation,
      repo: target.repo,
      project: job.project,
      branch: job.branch,
      database: "neondb",
      owner: auth.owner,
      site,
    };
    const credentials = {
      ref: "refs/heads/" + target.ref,
      sha: target.sha,
      vercelToken: access.token,
      neonToken: token,
      binding: {
        id: target.id,
        accountId: access.accountId,
        integration: access.integration,
        deployment: job.deployment,
      },
    };
    const ok = await manageSelection(selected, credentials, database, send, () => {});
    requireMatch(ok);
  };
  report({ stage: "project" });
  await verifyProject(send, job);
  const found = await readSettings();
  if (job.deployment) {
    requireMatch(found.size === 6);
    report({ stage: "authorize" });
    await manage("authorize-owner");
    return;
  }

  report({ stage: "database" });
  if (!job.project) {
    // A lost create response is ambiguous. Never create a second billable project on retry.
    requireMatch(!job.creating);
    report({ creating: true });
    const created = await neon(send, token, "/projects", {
      project: { name: site, org_id: job.org, pg_version: 17 },
    });
    requireMatch(created.project?.org_id === job.org && /^[a-z0-9-]+$/.test(created.project.id));
    job.project = created.project.id;
    report({ project: job.project });
  }
  const branch = await defaultBranch(send, token, job.project);
  if (job.branch) requireMatch(branch === job.branch);
  job.branch = branch;
  report({ branch, stage: "settings" });
  await call(path, "PATCH", {
    rootDirectory: "starter",
    framework: "nextjs",
    sourceFilesOutsideRootDirectory: true,
    autoExposeSystemEnvs: true,
    buildCommand: null,
    installCommand: null,
    outputDirectory: null,
    nodeVersion: "24.x",
  });
  for (const [key, value] of Object.entries(settings)) {
    if (!found.has(key))
      await call(envPath, "POST", {
        key,
        value,
        type: "sensitive",
        target: ["production"],
        comment,
      });
  }
  const verified = await readSettings();
  requireMatch(Object.keys(settings).every((key) => verified.has(key)));
  report({ stage: "prepare" });
  await manage("install");
  report({ stage: "deploy" });
  await verifyProject(send, job);
  requireMatch((await readSettings()).size === 6);
  const release = await call("v13/deployments", "POST", {
    name: site,
    project: target.id,
    target: "production",
    gitSource: { type: "github", repoId: Number(target.repo), ref: target.ref, sha: target.sha },
  });
  requireMatch(/^dpl_[a-zA-Z0-9]+$/.test(release.id) && release.id !== target.initial);
  report({ deployment: release.id });
}

export async function deploymentStatus(send, job) {
  const release = await vercel(send, job.access, "v13/deployments/" + job.deployment);
  requireMatch(
    release.id === job.deployment &&
      release.projectId === job.target.id &&
      release.target === "production",
  );
  if (["INITIALIZING", "QUEUED", "BUILDING"].includes(release.readyState)) return false;
  requireMatch(
    release.readyState === "READY" &&
      (release.gitSource?.sha ?? release.meta?.githubCommitSha) === job.target.sha,
  );
  return true;
}
