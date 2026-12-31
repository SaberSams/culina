import {
  browserCheck,
  checkSemantics,
  keyPress,
  checkSkip,
  until,
} from "../tests/fixtures/browser.mjs";
import assert from "node:assert/strict";

export async function checkLayout(origin) {
  const inspect = async (session, link) => {
    const { call, evaluate } = session;
    await checkSemantics(session);
    await call("Page.bringToFront");
    for (const label of ["Storefront", "Explore dashboard"]) {
      await keyPress(call, "Tab");
      assert.equal(await evaluate("document.activeElement.innerText.trim()"), label);
      assert.ok(await evaluate('document.activeElement.matches(":focus-visible")'));
    }
    await checkSkip(session, link);
  };
  await browserCheck(origin, ["", "menu", "schedule"], (s) => inspect(s, ".store-skip"), {
    storefront: true,
  });
  await browserCheck(origin, ["admin/overview", "admin/recipes"], (s) =>
    inspect(s, ".culina-skip"),
  );
}

// Drive the public client through the real Next proxy on an isolated CI installation.
export async function checkSignIn(origin) {
  await browserCheck(
    origin,
    ["admin/sign-in"],
    async (session) => {
      const { call, evaluate } = session;
      await checkSemantics(session);
      const waitFor = async (selector) =>
        until(
          async () => {
            try {
              return await evaluate(
                'document.readyState==="complete" && !!document.querySelector(' +
                  JSON.stringify(selector) +
                  ")",
              );
            } catch (error) {
              if (/context|navigation/i.test(error.message)) return false;
              throw error;
            }
          },
          "owner flow " + selector,
          160,
        );
      const click = async (selector) =>
        evaluate("document.querySelector(" + JSON.stringify(selector) + ").click()");
      async function enter(selector, text) {
        await waitFor(selector);
        await evaluate("document.querySelector(" + JSON.stringify(selector) + ").focus()");
        await call("Input.insertText", { text });
        await click(".login-form button[type=submit]");
      }
      await enter("input[type=email]", "baker@example.invalid");
      await enter("input[name=code]", "123456");
      for (const step of ["business", "theme", "modules"]) {
        await waitFor(".guided-setup[data-step=" + step + "] form");
        if (step === "business")
          await evaluate('document.querySelector("select[name=businessType]").value="bakery"');
        if (step === "theme") await click("input[name=preset][value=bakery]");
        await click(".guided-setup input[name=confirm]");
        await click(".guided-setup button[type=submit]");
      }
      await waitFor(".guided-setup[data-step=complete]");
      await call("Page.navigate", { url: origin + "/admin" });
      await waitFor(".admin-exit button");
      assert.equal(await evaluate("location.pathname"), "/admin/overview");
      await click(".admin-exit button");
      await waitFor(".login-form input[type=email]");
      console.log(
        "Verified email code, first sign-in, guided setup, dashboard and sign-out in Chrome",
      );
    },
    { storefront: true, widths: [390] },
  );
}
