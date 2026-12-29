import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { browserCheck } from "../reference/browser.mjs";

const connected = process.env.CULINA_DEMO_CONNECTED === "1";
const server = spawn(
  process.execPath,
  ["../../node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "36427"],
  { cwd: "apps/demo", stdio: "inherit" },
);
const get = (path) => fetch("http://127.0.0.1:36427" + path, { redirect: "manual" });
try {
  let home;
  for (let n = 0; n < 100 && server.exitCode === null; n++) {
    try {
      home = await get("/");
      break;
    } catch {
      await delay(100);
    }
  }
  assert.equal(home?.status, 200);
  const html = await home.text();
  assert.match(html, /focaccia/);
  assert.equal(html.includes("Admin sign-in"), connected);
  if (connected) {
    assert.equal((await get("/admin")).headers.get("location"), "/admin/sign-in");
    assert.match(await (await get("/admin/sign-in")).text(), /Sign in with GitHub/);
  } else {
    for (const route of [
      "/admin",
      "/admin/overview",
      "/admin/setup",
      "/admin/setup/save",
      "/auth/login",
      "/auth/callback",
      "/menu",
      "/schedule",
    ]) {
      assert.equal((await get(route)).status, 404, route);
    }
    await browserCheck("http://127.0.0.1:36427", [""], async ({ evaluate }) => {
      async function waitFor(condition) {
        for (let i = 0; i < 60; i++) {
          if (await evaluate(condition)) return;
          await delay(100);
        }
        assert.fail("Timed out: " + condition);
      }
      async function go(hash, title) {
        await evaluate(`document.querySelector('nav a[href="#${hash}"]').click()`);
        await waitFor(`document.querySelector('h1')?.textContent===${JSON.stringify(title)}`);
        assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"));
      }
      await go("recipes", "Recipes");
      await go("inventory", "Inventory");
      await go("purchasing", "Purchasing");
      await waitFor("!!document.querySelector('.ingredients button')");
      await evaluate("document.querySelector('.ingredients button').click()");
      await go("production", "Production");
      await waitFor("document.body.innerText.includes('Bake 24 slices')");
      await evaluate("document.querySelector('section button').click()");
      await waitFor("document.body.innerText.includes('24 slices packed')");
      await go("costing", "Costing");
      await go("menu", "Menu & markets");
      await waitFor("document.body.innerText.includes('24 of 24 packed')");
      await evaluate("document.querySelector('.tools button').click()");
      await waitFor("document.body.innerText.includes('0 of 24 packed')");
      await go("overview", "Overview");
    });
  }
} finally {
  server.kill();
}
