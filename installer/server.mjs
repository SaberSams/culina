import { randomBytes } from "node:crypto";
import { fork } from "node:child_process";
import { createServer } from "node:http";
import {
  cloneDetails,
  defaultBranch,
  deployLink,
  githubApp,
  neonAccess,
  neonConsent,
  projects,
  requireMatch,
  vercelConsent,
  verifyProject,
} from "./providers.mjs";
import { deploymentStatus } from "./operate.mjs";
import { page, style } from "./view.mjs";

function run(job, report) {
  return new Promise((resolve, reject) => {
    const worker = fork(new URL("./worker.mjs", import.meta.url), [], {
      env: {},
      execArgv: ["--experimental-strip-types"],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      timeout: 180000,
    });
    worker.on("message", report);
    worker.once("error", reject);
    worker.once("exit", (code) => (code === 0 ? resolve() : reject(Error("Operator stopped"))));
    worker.send(job);
  });
}

const cookie = "__Host-culina-install";
const nonce = () => randomBytes(32).toString("hex");
const lifetime = 45 * 60 * 1000;
const headers = {
  "Cache-Control": "private, no-store",
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'self'; form-action 'self' https://github.com https://vercel.com https://oauth2.neon.tech; base-uri 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex",
};

function one(params, name) {
  const values = params.getAll(name);
  requireMatch(values.length === 1 && values[0] && values[0].length <= 512);
  return values[0];
}
async function form(req, origin) {
  requireMatch(
    req.headers.origin === origin &&
      req.headers["content-type"]?.split(";")[0] === "application/x-www-form-urlencoded",
  );
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    requireMatch(text.length <= 1024);
  }
  const values = new URLSearchParams(text);
  requireMatch([...values.keys()].every((key) => ["action", "proof", "choice"].includes(key)));
  return values;
}
function move(flow, step) {
  flow.state = nonce();
  flow.step = step;
}

// A session is local to a single trusted operator instance. No provider token,
// API key, GitHub numeric ID or database connection is serialized to the page.
export function installer(config, { send = fetch, worker = run, now = Date.now } = {}) {
  const origin = new URL(config.origin);
  requireMatch(
    origin.origin === config.origin &&
      origin.protocol === "https:" &&
      /^oac_[a-zA-Z0-9]+$/.test(config.vercel.id) &&
      /^[a-z0-9-]+$/.test(config.vercel.slug) &&
      config.vercel.secret &&
      config.neon.id &&
      config.neon.secret &&
      /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(config.revision),
  );
  const sessions = new Map();
  const sweep = () => {
    for (const [id, flow] of sessions) if (flow.started + lifetime <= now()) sessions.delete(id);
  };
  const timer = setInterval(sweep, 60000);
  timer.unref();

  function startWorker(flow) {
    const job = flow.job;
    const authorizing = !!job.deployment;
    move(flow, "working");
    const report = (state) => {
      if (state.stage) flow.stage = state.stage;
      for (const key of ["project", "creating", "branch", "deployment"])
        if (state[key]) job[key] = state[key];
    };
    worker(structuredClone(job), report)
      .then(() => {
        if (!authorizing) {
          requireMatch(job.deployment);
          move(flow, "building");
        } else {
          // Retire credentials immediately. A sign-in link has no claim embedded in it.
          flow.job = { host: job.host };
          move(flow, "ready");
        }
      })
      .catch(() => move(flow, job.creating && !job.project ? "uncertain" : "paused"));
  }

  async function act(flow, values) {
    const action = one(values, "action");
    requireMatch(one(values, "proof") === flow.state && action === flow.step);
    const job = flow.job;
    if (action === "organization") {
      const chosen = flow.orgs.find((o) => o.id === one(values, "choice"));
      requireMatch(chosen);
      job.org = chosen.id;
      flow.orgName = chosen.name;
      flow.projects = await projects(send, job.token, job.org);
      move(flow, "database");
    } else if (action === "database") {
      const choice = one(values, "choice");
      if (choice !== "new") {
        const selected = flow.projects.find((p) => p.id === choice);
        requireMatch(selected);
        job.branch = await defaultBranch(send, job.token, choice);
        job.project = choice;
        flow.projectName = selected.name;
      }
      move(flow, "github");
    } else if (["confirm", "authorize", "paused"].includes(action)) {
      requireMatch(job.auth && job.target);
      if (action === "confirm")
        requireMatch(!job.deployment && one(values, "choice") === "confirm");
      if (action === "authorize") requireMatch(job.deployment);
      startWorker(flow);
    } else if (action === "status") {
      move(flow, "building");
    } else throw Error();
  }

  async function callback(flow, url) {
    const job = flow.job;
    if (flow.step === "clone" && url.pathname === "/return/" + flow.state) {
      Object.assign(job, cloneDetails(url.searchParams, flow.site));
      move(flow, "vercel");
      return;
    }
    requireMatch(
      ["vercel", "neon", "github"].includes(flow.step) &&
        url.pathname === "/" + flow.step &&
        one(url.searchParams, "state") === flow.state,
    );
    flow.state = nonce();
    if (url.searchParams.has("error")) return;
    const code = one(url.searchParams, "code");
    if (flow.step === "vercel") {
      job.access = await vercelConsent(send, config, code);
      job.target = await verifyProject(send, job);
      move(flow, "neon");
    } else if (flow.step === "neon") {
      const { token, orgs } = await neonAccess(send, config, code);
      job.token = token;
      flow.orgs = orgs;
      move(flow, "organization");
      if (orgs.length === 1) {
        await act(
          flow,
          new URLSearchParams({ action: flow.step, proof: flow.state, choice: orgs[0].id }),
        );
      }
    } else {
      job.auth = await githubApp(send, job, code);
      move(flow, "confirm");
    }
  }

  const server = createServer(async (req, res) => {
    const redirect = (to = "/", extra = {}) =>
      res.writeHead(303, { ...headers, Location: to, ...extra }).end();
    const show = (status, flow) => res.writeHead(status, headers).end(page(config, flow));
    let locked;
    try {
      const url = new URL(req.url, origin);
      requireMatch(
        url.origin === config.origin &&
          req.url.length < 4096 &&
          ["GET", "POST"].includes(req.method),
      );
      if (req.method === "GET" && url.pathname === "/style.css") {
        res.writeHead(200, { ...headers, "Content-Type": "text/css; charset=utf-8" }).end(style);
        return;
      }
      sweep();
      const ids = (req.headers.cookie ?? "").split(/; */).filter((k) => k.startsWith(cookie + "="));
      const key = ids.length === 1 ? ids[0].slice(cookie.length + 1) : "";
      const values = req.method === "POST" ? await form(req, config.origin) : null;
      const flow = sessions.get(key);
      if (values && url.pathname === "/start" && one(values, "action") === "start") {
        requireMatch(!flow && sessions.size < 100);
        const id = nonce(),
          site = "culina-" + randomBytes(6).toString("hex"),
          started = now();
        const fresh = { site, started, job: { site, started } };
        move(fresh, "clone");
        sessions.set(id, fresh);
        redirect(deployLink(config, fresh), {
          "Set-Cookie":
            cookie +
            "=" +
            id +
            "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" +
            lifetime / 1000,
        });
        return;
      }
      if (!flow && !values && url.pathname === "/") return show(200);
      requireMatch(flow && !flow.lock && flow.started + lifetime > now());
      flow.lock = true;
      locked = flow;
      if (values && url.pathname === "/cancel") {
        requireMatch(one(values, "proof") === flow.state && flow.step !== "working");
        sessions.delete(key);
        return redirect("/", {
          "Set-Cookie": cookie + "=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0",
        });
      }
      if (values && url.pathname === "/next") {
        await act(flow, values);
      } else if (!values && url.pathname === "/") {
        if (flow.step === "building") {
          try {
            if (await deploymentStatus(send, flow.job)) move(flow, "authorize");
          } catch {
            move(flow, "status");
          }
        }
        return show(200, flow);
      } else if (!values) {
        await callback(flow, url);
      } else throw Error();
      redirect();
    } catch {
      // Neither the request URL nor raw upstream/driver errors are safe to log.
      show(400, { step: "blocked" });
    } finally {
      if (locked) locked.lock = false;
    }
  });
  server.on("close", () => {
    clearInterval(timer);
    sessions.clear();
  });
  return server;
}
