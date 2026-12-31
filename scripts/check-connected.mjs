// Never use the shell's database connection. Provision fresh, isolated CI databases.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { Client } from "pg";
import { connection } from "../lib/storage.ts";
import { newPlan, runNeonSetup } from "./neon-setup.ts";
import { withDatabase } from "../lib/db/index.ts";
import { initializePlatform, setupTarget } from "./initialize.ts";
import { checkSignIn } from "./check-layout.mjs";
import { readiness } from "../lib/readiness.ts";

const port = Number(process.env.CULINA_CI_PORT);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const local = new URL("postgresql://postgres:disposable-ci@127.0.0.1:" + port + "/culina_ci");
const admin = new Client({ connectionString: local.href });
const issuer = "https://fixture.invalid/db/auth",
  subject = "00000000-0000-4000-8000-000000000001";
const origin = "http://127.0.0.1:3159";
await admin.connect();
const sites = [];
try {
  for (const name of ["Willow Test Kitchen", "Maple Test Bakery"]) {
    const id = "template_" + randomUUID().replaceAll("-", "").slice(0, 12);
    await admin.query("CREATE DATABASE " + id);
    const adminUrl = new URL("/" + id, local);
    const plan = newPlan(adminUrl, subject, issuer);
    const runtime = new URL(plan.DATABASE_URL);
    runtime.searchParams.set("application_name", "culina-" + plan.CULINA_INSTALLATION_ID);
    const vars = {
      NEON_AUTH_BASE_URL: issuer,
      NEON_AUTH_COOKIE_SECRET: plan.NEON_AUTH_COOKIE_SECRET,
      APP_ORIGIN: origin,
      DATABASE_URL: runtime.href,
    };
    process.env.BUSINESS_NAME = name;
    await assert.rejects(
      runNeonSetup(connection, plan, adminUrl, false, (stage) => {
        if (stage === "core") throw Error("test interruption");
      }),
      /test interruption/,
    );
    await runNeonSetup(connection, plan, adminUrl, true);
    await runNeonSetup(connection, plan, adminUrl, true);
    await assert.rejects(
      runNeonSetup(connection, { ...plan, OWNER_NEON_ID: randomUUID() }, adminUrl, true),
      /mismatch/,
    );
    Object.assign(process.env, vars);
    assert.equal(await readiness(connection), "ready");
    await withDatabase(connection(plan.MIGRATION_DATABASE_URL), (operator) =>
      withDatabase(connection(plan.DATABASE_URL), (reader) =>
        initializePlatform(
          operator,
          reader,
          setupTarget(plan.DATABASE_URL, plan.MIGRATION_DATABASE_URL, plan.CULINA_INSTALLATION_ID),
          { kind: "upgrade", existingActor: "1", link: { issuer, subject }, importSettings: false },
        ),
      ),
    );
    assert.equal(await readiness(connection), "ready");
    process.env.NEON_AUTH_BASE_URL = "https://other.invalid/db/auth";
    assert.equal(await readiness(connection), "owner");
    process.env.NEON_AUTH_BASE_URL = issuer;
    sites.push({ name, vars, adminUrl });
  }
} finally {
  await admin.end();
}
// Also verify that a prepared DATABASE_URL alone selects business data.
const publicOnly = { name: sites[0].name, vars: { DATABASE_URL: sites[0].vars.DATABASE_URL } };
for (const { vars, adminUrl, name } of [publicOnly, ...sites]) {
  const env = { ...process.env, ...vars };
  if (!adminUrl) {
    delete env.NEON_AUTH_BASE_URL;
    delete env.NEON_AUTH_COOKIE_SECRET;
    delete env.APP_ORIGIN;
  }
  const server = spawn(
    process.execPath,
    [
      ...(adminUrl ? ["--import", "./tests/fixtures/neon-transport.mjs"] : []),
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      "3159",
    ],
    { stdio: "inherit", env },
  );
  try {
    const request = (path, init = {}) => fetch(origin + path, { redirect: "manual", ...init });
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw Error("Next failed to start");
      try {
        await request("/admin/sign-in");
        break;
      } catch {
        await wait(150);
      }
    }
    const home = await (await request("/")).text();
    assert.ok(home.includes(name), "Missing connected business");
    assert.ok(!home.includes("Orchard Lane Bakery") && !home.includes("Sample bakery"));
    const signIn = await (await request("/admin/sign-in")).text();
    if (!adminUrl) {
      assert.ok(!signIn.includes("Email me a code"));
      assert.equal((await request("/admin/settings")).status, 404);
      assert.equal((await request("/admin/recipes")).status, 404);
      console.log("Verified storefront with DATABASE_URL alone");
      continue;
    }
    assert.ok(signIn.includes("Email me a code"), "Missing Neon Auth form");
    assert.equal((await request("/admin/settings")).status, 404);
    if (process.env.CULINA_CHROME && name === sites[0].name) await checkSignIn(origin);
    const post = (path, site = origin, cookie = "") =>
      request("/api/auth/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: site, cookie },
        body: JSON.stringify({ email: "baker@example.invalid", otp: "123456" }),
      });
    assert.equal((await post("sign-in/email-otp", "https://other.invalid")).status, 403);
    assert.equal((await post("email-otp/send-verification-otp")).status, 200);
    const login = await post("sign-in/email-otp");
    assert.equal(login.status, 200);
    const cookie = login.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    assert.ok(cookie.includes("session_token"));
    const settings = () => request("/admin/settings", { headers: { cookie } });
    const landing = await request("/admin", { headers: { cookie } });
    assert.equal(
      landing.headers.get("location"),
      process.env.CULINA_CHROME && name === sites[0].name ? "/admin/overview" : "/admin/setup",
    );
    assert.equal((await settings()).status, 200, "authorized owner");
    assert.equal((await settings()).status, 200, "restored session");
    assert.equal((await post("sign-out", origin, cookie)).status, 200);
    assert.equal((await settings()).status, 404, "signed-out session");
    assert.equal((await post("sign-in/email-otp")).status, 200);
    assert.equal((await settings()).status, 200, "signed back in");
    const client = new Client({ connectionString: adminUrl.href });
    await client.connect();
    try {
      assert.equal(
        (await client.query("SELECT count(*) FROM public.recipe_cards")).rows[0].count,
        "0",
      );
      await client.query("UPDATE public.manager_accounts SET active=false");
      assert.equal((await settings()).status, 404, "disabled membership");
    } finally {
      await client.end();
    }
    console.log("Verified connected installation", name);
  } finally {
    if (server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
  }
}
