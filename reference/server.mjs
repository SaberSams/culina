import { createServer } from "node:http";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Children, cloneElement, createElement as h, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { renderModule, submitModule, recipePhoto } from "@sabersams/culina-ui/modules";
import { Workflow, Submit } from "@sabersams/culina-ui/workflows";
import { Calculator } from "@sabersams/culina-costing/calculator";
import { install } from "./installation.mjs";

// Render the authorized shell on the server. React escapes JSON attributes.
function interactive(node) {
  if (Array.isArray(node)) return Children.map(node, interactive);
  if (!isValidElement(node)) return node;
  if (node.type === Workflow || node.type === Calculator) {
    const { view, path, stockName, estimate, preferredUnits, cardSize } = node.props;
    return h(
      "div",
      {
        key: node.key,
        "data-widget": node.type === Workflow ? "workflow" : "calculator",
        "data-props": JSON.stringify({ view, path, stockName, estimate, preferredUnits, cardSize }),
      },
      node,
    );
  }
  if (node.type === Submit)
    return h(
      "form",
      { key: node.key, "data-command": node.props.command },
      h("fieldset", { className: "culina-action" }, node.props.children),
    );
  return node.props.children ? cloneElement(node, {}, interactive(node.props.children)) : node;
}
async function payload(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1000000) throw Error("Request too large");
    chunks.push(chunk);
  }
  const { command, input } = JSON.parse(Buffer.concat(chunks).toString());
  if (command === "recipe") return [command, input];
  const form = new FormData();
  for (const [key, value] of input) {
    if (typeof key !== "string" || typeof value !== "string") throw Error("Expected text");
    form.append(key, value);
  }
  return [command, form];
}
export async function start(
  profile,
  { render = renderModule, shellCss = "", configure, logos = new Map() } = {},
) {
  if (process.env.NODE_ENV === "production" || process.env.VERCEL || process.env.VERCEL_ENV)
    throw Error("The synthetic reference host is local development only");
  const { outputFiles } = await build({
    absWorkingDir: fileURLToPath(new URL(".", import.meta.url)),
    entryPoints: ["client.mjs"],
    bundle: true,
    minify: true,
    write: false,
    outdir: "out",
    platform: "browser",
  });
  const assets = new Map(
    outputFiles.map((file) => [
      file.path.endsWith(".css") ? "/client.css" : "/client.js",
      file.contents,
    ]),
  );
  if (shellCss)
    assets.set(
      "/client.css",
      Buffer.concat([assets.get("/client.css"), Buffer.from("\n" + shellCss)]),
    );
  const { host, modules, close, publicView, invalidations, brand, presentation, category } =
    await install(profile, configure);
  const paths = new Map(modules.map((key) => [host.routes.href(key), key]));
  const basePath = host.routes.href("overview").slice(0, -"/overview".length);
  async function handle(req, res) {
    const send = (status, body = "", type = "text/plain") => {
      res.writeHead(status, {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      });
      res.end(body);
    };
    if (req.headers.host !== address) return send(403);
    const { pathname, searchParams } = new URL(req.url, url);
    if (req.method === "POST" && pathname === "/command") {
      if (req.headers.origin !== url || req.headers["content-type"] !== "application/json")
        return send(403);
      const [command, input] = await payload(req);
      const result = await submitModule(host, req, command, input);
      return send(200, JSON.stringify(result), "application/json");
    }
    if (req.method !== "GET") return send(405);
    if (assets.has(pathname))
      return send(
        200,
        assets.get(pathname),
        pathname.endsWith(".css") ? "text/css" : "text/javascript",
      );
    if (logos.has(pathname)) return send(200, logos.get(pathname), "image/svg+xml");
    if (pathname === "/favicon.ico") return send(204);
    if (pathname === host.routes.href("recipes") + "/photo") {
      const bytes = await recipePhoto(host, req, searchParams.get("id"));
      return bytes ? send(200, bytes, "image/jpeg") : send(404);
    }
    const key = !configure && pathname === "/" ? "overview" : paths.get(pathname);
    if (!key) return send(404);
    const screen = await render(
      host,
      req,
      key,
      () => {
        throw Error("Client dispatch required");
      },
      Object.fromEntries(searchParams),
    );
    if (!screen) return send(403);
    const markup = renderToStaticMarkup(interactive(screen));
    send(
      200,
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Culina · ${key}</title><link rel="stylesheet" href="/client.css"><script defer src="/client.js"></script></head><body><div class="demo">Culina reference · Synthetic data · Changes reset on restart</div>${markup}</body></html>`,
      "text/html; charset=utf-8",
    );
  }
  let queue = Promise.resolve();
  const server = createServer((req, res) => {
    queue = queue
      .then(() => handle(req, res))
      .catch(() => {
        if (!res.headersSent) res.writeHead(400);
        res.end("Unable to process request");
      });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = "127.0.0.1:" + server.address().port,
    url = "http://" + address;
  return {
    url,
    modules,
    basePath,
    brand,
    presentation,
    category,
    publicView,
    invalidations,
    async close() {
      server.close();
      await once(server, "close");
      await queue;
      await close();
    },
  };
}
