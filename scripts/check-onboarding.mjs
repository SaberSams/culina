import assert from "node:assert/strict";
import {
  browserCheck,
  checkSemantics,
  checkSkip,
  keyPress,
  reviewWidths,
} from "../reference/browser.mjs";

const path = "/admin/setup";

function submit(item, body, session = item.session, origin = item.env.APP_ORIGIN) {
  return fetch(item.env.APP_ORIGIN + path + "/save", {
    method: "POST",
    redirect: "manual",
    headers: { cookie: session, origin },
    body,
  });
}

export async function checkSetupDenied(item, session) {
  const html = await (await item.get(path, session)).text();
  assert.ok(
    html.includes("Ask your operator") && !html.includes('name="proof"') && !html.includes("<form"),
  );
  assert.equal((await submit(item, new URLSearchParams(), session)).status, 403);
}

async function inspectStep(item, step) {
  const chrome =
    process.env.CULINA_CHROME || (process.env.GITHUB_ACTIONS === "true" ? "google-chrome" : "");
  if (!chrome) return;
  const url = item.env.APP_ORIGIN;
  await browserCheck(
    url,
    ["admin/setup"],
    async ({ call, evaluate, target }) => {
      await checkSemantics({ call, evaluate, target });
      assert.equal(await evaluate('document.querySelector(".guided-setup").dataset.step'), step);
      assert.equal(await evaluate('document.querySelectorAll("[aria-current=step]").length'), 1);
      assert.ok(
        await evaluate(
          `[...document.querySelectorAll(".guided-setup :is(select,button,.choice,.setup-preset,a,input[type=text],input:not([type]))")].every(el=>el.getBoundingClientRect().height>=44)`,
        ),
      );
      await checkSkip({ call, evaluate }, ".culina-skip");
      await keyPress(call, "Tab");
      assert.equal(
        await evaluate("document.activeElement.name"),
        { business: "name", theme: "preset", modules: "inventory" }[step],
      );
      assert.ok(await evaluate("document.activeElement.matches(':focus-visible')"));
      if (step === "theme") {
        const before = await evaluate("document.activeElement.value");
        await keyPress(call, "ArrowRight");
        assert.notEqual(await evaluate("document.activeElement.value"), before);
      }
    },
    {
      chrome,
      widths: reviewWidths,
      reducedMotion: true,
      prepare: async (call) => {
        const [name, value] = item.session.split("=");
        assert.ok((await call("Network.setCookie", { url, name, value, httpOnly: true })).success);
      },
    },
  );
}

export async function checkOnboarding(item, other) {
  const origin = item.env.APP_ORIGIN;
  await checkSetupDenied(item, "");
  await checkSetupDenied(item, other.session);
  assert.equal((await item.get(path + "?step=complete", item.session)).status, 404);
  const load = async (step, session = item.session) => {
    const response = await item.get(path, session);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const html = await response.text();
    assert.ok(html.includes('data-step="' + step + '"'), "Expected " + step);
    for (const value of [
      item.env.DATABASE_URL,
      item.env.CULINA_INSTALLATION_ID,
      item.env.GITHUB_CLIENT_SECRET,
      item.env.SESSION_KEY,
      "synthetic_owner_token",
      "MIGRATION_DATABASE_URL",
      "OWNER_GITHUB_ID",
    ])
      assert.ok(!html.includes(value), "Setup exposed private data");
    return html;
  };
  const steps = [
    [
      "business",
      {
        name: "Willow Pantry",
        businessType: "bakery",
        timeZone: "America/Los_Angeles",
        preferredUnits: "metric",
      },
    ],
    ["theme", { preset: "market-vendor" }],
    [
      "modules",
      {
        inventory: "on",
        purchasing: "on",
        recipes: "on",
        production: "on",
        catalog: "on",
        costing: "on",
      },
    ],
  ];
  for (const [step, fields] of steps) {
    const html = await load(step);
    const revision = html.match(/name="revision" value="(\d+)"/)?.[1];
    const proof = html.match(/name="proof" value="([a-f0-9]{64})"/)?.[1];
    assert.ok(revision && proof);
    assert.ok((await load(step, item.second)).includes('name="revision" value="' + revision + '"'));
    if (step === "theme") assert.match(html, /<input(?=[^>]+value="bakery")(?=[^>]+checked)[^>]+>/);
    await inspectStep(item, step);
    const body = new URLSearchParams({ revision, proof, confirm: "yes", ...fields });
    assert.equal((await submit(item, body, item.session, other.env.APP_ORIGIN)).status, 403);
    const tampered = new URLSearchParams(body);
    tampered.set("proof", "unknown");
    assert.equal((await submit(item, tampered)).status, 403);
    const invalid = new URLSearchParams(body);
    invalid.set("step", "complete");
    assert.match((await submit(item, invalid)).headers.get("location"), /result=invalid/);
    await load(step);
    // Independent active sessions race the same revision. Refresh after losing the response.
    const results = await Promise.all([submit(item, body), submit(item, body, item.second)]);
    assert.ok(results.every((response) => response.status === 303));
    const urls = results.map((response) => response.headers.get("location"));
    assert.deepEqual(urls.sort(), [origin + path, origin + path + "?result=conflict#feedback"]);
    assert.match((await submit(item, body)).headers.get("location"), /result=conflict/);
  }
  const done = await load("complete", item.second);
  assert.ok(
    done.includes("Willow Pantry") &&
      done.includes("Market vendor") &&
      done.includes("Open dashboard") &&
      done.includes('href="/admin/settings/website"'),
  );
  assert.ok(!done.includes('name="proof"'));
  assert.ok((await (await item.get("/")).text()).includes('data-preset="market-vendor"'));
  assert.ok((await (await other.get("/")).text()).includes('data-preset="classic"'));
  assert.equal((await item.get("/admin/overview", item.session)).status, 200);
  assert.ok((await (await other.get(path, other.session)).text()).includes('data-step="business"'));
  console.log(
    "Guided setup passed. Owner-only steps resumed across sessions, stale saves were rejected and the second installation stayed independent.",
  );
}
