import { checkLayout } from "./check-layout.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { once } from "node:events";
import { exampleMode } from "../lib/deployment.mjs";

if (!exampleMode()) throw Error("Run the smoke test with no installation settings");
const port = "3157",
  origin = "http://127.0.0.1:" + port;
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", port],
  { stdio: "inherit" },
);
try {
  for (let n = 0; n < 100; n++) {
    if (server.exitCode !== null) throw Error("Next failed to start");
    try {
      await fetch(origin + "/api/auth/get-session");
      break;
    } catch {
      await wait(200);
    }
  }
  for (const [path, pattern] of [
    ["/", /Orchard Lane Bakery/],
    ["/menu", /Dark chocolate chunk/],
    ["/schedule", /Orchard Farmers Market/],
    ["/admin", /Orchard Lane Bakery/],
    ["/admin/recipes", /Oatmeal raisin/],
    ["/admin/inventory", /Bread flour/],
    ["/admin/costing", /Costing/],
    ["/admin/catalog", /Menu/],
    ["/admin/purchasing", /Purchasing/],
    ["/admin/production", /Production/],
  ]) {
    const response = await fetch(origin + path);
    const body = await response.text();
    assert.equal(response.status, 200, path);
    assert.ok(pattern.test(body), path + " missing expected content");
    assert.match(body, /Sample bakery/);
    assert.doesNotMatch(body, /NEXT_HTTP_ERROR_FALLBACK;500|Unable to load this section/);
    console.log("OK", path);
  }
  for (const path of [
    "/admin/settings",
    "/api/auth/get-session",
    "/auth/login",
    "/auth/callback",
  ]) {
    assert.equal((await fetch(origin + path)).status, 404, path);
  }
  if (process.env.CULINA_CHROME) await checkLayout(origin);
} finally {
  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
}
