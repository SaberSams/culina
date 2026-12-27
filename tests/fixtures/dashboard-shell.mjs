// Read-only synthetic host for shell verification. Never use as an auth or DB adapter.
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement as h } from "react";
import { DashboardPageState, DashboardPanel } from "@sabersams/culina-dashboard";
import { renderDashboardOverview, renderDashboardPage } from "@sabersams/culina-dashboard/server";

const labels = {
  overview: "Overview",
  inventory: "Inventory",
  recipes: "Recipes",
  purchasing: "Purchasing and receiving",
  costing: "Costing",
  production: "Production",
  catalog: "Catalog",
};
export function shellProfile(profile) {
  if (profile !== "fern" && profile !== "juniper") throw Error("Unknown test profile");
  const full = profile === "fern";
  const name = full ? "Fern Bakery" : "Juniper Pantry";
  const features = full ? ["inventory", "recipes", "purchasing"] : ["inventory", "recipes"];
  const extensions = full ? ["costing", "production", "catalog"] : [];
  const routes = { href: (key) => "/" + profile + "/" + key, invalidate: async () => {} };
  const destination = (key) => ({ label: labels[key], href: routes.href(key) });
  const calls = [];
  const subject = full ? "42" : "43";
  const config = {
    admin: {
      name,
      accent: full ? "#e4bb63" : "#165f52",
      sidebar: full ? "#223344" : "#f0e9d8",
      roles: ["owner", "employee"],
      features,
      navigation: ["overview", ...features].map((area) => ({ area, ...destination(area) })),
    },
    extensions: Object.fromEntries(extensions.map((key) => [key, destination(key)])),
  };
  const scope = {
    config,
    // Only the overview's metrics method is used. The other stubs represent
    // registered modules for shell tests, not operational service implementations.
    services: {
      overview: {
        metrics: async (key) => {
          calls.push(key);
          return [{ label: key === "overview" ? "Locations" : labels[key] + " records", value: 2 }];
        },
      },
      ...Object.fromEntries([...features, ...extensions].map((key) => [key, {}])),
    },
    lookup: async ({ subject: id }) =>
      id === subject ? { active: true, actorId: id, role: full ? "owner" : "employee" } : null,
    authorizeExtension: async (_principal, key, op) => extensions.includes(key) && op === "read",
  };
  const host = {
    routes,
    verifiedIdentity: async (request) =>
      request === "synthetic" ? { provider: "github", subject } : null,
    withInstallation: async (_request, work) => work(scope),
  };
  return { host, scope, calls, name };
}

export async function startShellFixture() {
  const profiles = { fern: shellProfile("fern"), juniper: shellProfile("juniper") };
  const assets = new Map([
    ["/ui.css", readFileSync(new URL(import.meta.resolve("@sabersams/culina-ui/dashboard.css")))],
    [
      "/shell.css",
      readFileSync(new URL(import.meta.resolve("@sabersams/culina-dashboard/shell.css"))),
    ],
  ]);
  const server = createServer(async (req, res) => {
    const send = (status, body = "", type = "text/plain") => {
      res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
      res.end(body);
    };
    try {
      if (req.headers.host !== address || req.method !== "GET") return send(403);
      const { pathname, searchParams } = new URL(req.url, url);
      if (assets.has(pathname)) return send(200, assets.get(pathname), "text/css");
      const [profile, module, extra] = pathname.slice(1).split("/");
      if (
        extra !== undefined ||
        !Object.hasOwn(profiles, profile) ||
        !Object.hasOwn(labels, module)
      )
        return send(404);
      const { host } = profiles[profile];
      const page =
        module === "overview"
          ? await renderDashboardOverview(host, "synthetic")
          : await renderDashboardPage(host, "synthetic", module, async () => {
              const state = searchParams.get("state");
              if (state === "not-found") return null;
              if (state === "error") throw Error("Synthetic private error");
              return {
                content: h(
                  DashboardPanel,
                  { title: "Host page" },
                  state === "empty" || state === "loading"
                    ? h(DashboardPageState, { status: state })
                    : h("p", null, "Synthetic read-only fixture content."),
                ),
              };
            });
      if (!page) return send(404);
      send(
        200,
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shell fixture</title><link rel="stylesheet" href="/ui.css"><link rel="stylesheet" href="/shell.css"><style>body{margin:0}</style></head><body>' +
          renderToStaticMarkup(page) +
          "</body></html>",
        "text/html; charset=utf-8",
      );
    } catch {
      if (!res.headersSent) send(500);
      else res.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = "127.0.0.1:" + server.address().port;
  const url = "http://" + address;
  return {
    url,
    paths: [
      "fern/overview",
      "fern/inventory",
      "fern/purchasing?state=empty",
      "fern/recipes?state=not-found",
      "fern/catalog?state=loading",
      "juniper/overview",
      "juniper/recipes?state=error",
    ],
    async close() {
      server.close();
      await once(server, "close");
    },
  };
}
