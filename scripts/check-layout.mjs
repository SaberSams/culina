import { browserCheck, checkSemantics, keyPress, checkSkip } from "../tests/fixtures/browser.mjs";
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
