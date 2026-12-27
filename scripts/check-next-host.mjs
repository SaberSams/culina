import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

// Use the same isolated packed consumer populated by check-dashboard-package.
export async function checkNextHost(consumer) {
  const app = mkdtempSync(join(consumer, "next-host-"));
  cpSync(resolve("tests/fixtures/next-host"), app, { recursive: true });
  const next = resolve("node_modules/next/dist/bin/next");
  symlinkSync(resolve("node_modules/next"), join(consumer, "node_modules/next"), "junction");
  writeFileSync(join(app, "package.json"), JSON.stringify({ private: true, type: "module" }));
  const listener = createServer();
  await new Promise((ok) => listener.listen(0, "127.0.0.1", ok));
  const port = listener.address().port;
  await new Promise((ok) => listener.close(ok));
  const origin = "http://127.0.0.1:" + port;
  const secret = randomBytes(32).toString("hex");
  const state = join(app, "fixture.json");
  const set = (role, active, writes = 0) =>
    writeFileSync(state, JSON.stringify({ role, active, writes }));
  const read = () => JSON.parse(readFileSync(state, "utf8"));
  const env = {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    CULINA_FIXTURE_SECRET: secret,
    CULINA_FIXTURE_STATE: state,
    CULINA_FIXTURE_ORIGIN: origin,
  };
  set("owner", true);
  let child;
  try {
    execFileSync(process.execPath, [next, "build", "--webpack"], {
      cwd: app,
      env,
      stdio: "inherit",
      timeout: 180000,
    });
    function scan(dir) {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) scan(path);
        else if (name.endsWith(".js")) {
          const source = readFileSync(path, "utf8");
          assert.ok(
            !source.includes(secret) &&
              !source.includes("Fixture private recipe") &&
              !source.includes("CULINA_FIXTURE_SECRET"),
            "Server material leaked into client asset",
          );
        }
      }
    }
    scan(join(app, ".next/static"));
    child = spawn(
      process.execPath,
      [next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
      { cwd: app, env, stdio: "inherit" },
    );
    const expiry = String(Date.now() + 120000);
    const cookie =
      "fixture-session=" + expiry + "." + createHmac("sha256", secret).update(expiry).digest("hex");
    const get = (path, session = cookie) =>
      fetch(origin + path, { headers: session ? { cookie: session } : {}, redirect: "manual" });
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        await get("/admin", "");
        ready = true;
        break;
      } catch {
        await delay(250);
      }
    }
    assert.ok(ready, "Next host did not start");
    const overview = await get("/admin/overview");
    assert.equal(overview.status, 200);
    assert.match(overview.headers.get("cache-control"), /no-store|private/);
    const markup = await overview.text();
    assert.match(markup, /Fixture Kitchen/);
    assert.equal((await get("/admin/overview", "")).status, 404);
    assert.equal((await get("/admin/inventory")).status, 404);
    assert.equal((await get("/admin/overview", "fixture-session=forged")).status, 404);
    const photo = await get("/admin/recipes/photo?id=same-card");
    assert.equal(photo.status, 200);
    assert.match(photo.headers.get("cache-control"), /no-store/);
    assert.equal((await get("/admin/recipes/photo?id=same-card", "")).status, 404);
    const action = markup.match(/name="(\$ACTION_ID_[^"]+)"/)?.[1];
    assert.ok(action, "Next did not emit a real server action identifier");
    async function post(session, requestOrigin) {
      const form = new FormData();
      form.append(action, "");
      const headers = {
        ...(session ? { cookie: session } : {}),
        ...(requestOrigin ? { origin: requestOrigin } : {}),
      };
      return fetch(origin + "/admin/overview", {
        method: "POST",
        body: form,
        headers,
        redirect: "manual",
      });
    }
    await post(cookie, origin);
    assert.equal(read().writes, 1, "Authorized server action did not commit");
    await post("", origin);
    await post(cookie, null);
    await post(cookie, "https://other.invalid");
    assert.equal(read().writes, 1, "Unauthorized or cross-origin action committed");
    set("employee", true, 1);
    await post(cookie, origin);
    assert.equal(read().writes, 1);
    assert.equal((await get("/admin/overview")).status, 200);
    set("owner", false, 1);
    await post(cookie, origin);
    assert.equal(read().writes, 1);
    assert.equal((await get("/admin/overview")).status, 404);
    assert.equal((await get("/admin/recipes/photo?id=same-card")).status, 404);
    console.log(
      "Next.js production build, real server actions, private routes and revoked sessions passed",
    );
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise((ok) => child.once("exit", ok));
      child.kill();
      await exited;
    }
    rmSync(app, { recursive: true, force: true });
  }
}
