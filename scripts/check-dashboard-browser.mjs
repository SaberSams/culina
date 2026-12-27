import assert from "node:assert/strict";
import { browserCheck } from "../reference/browser.mjs";

/** Run real layout/keyboard checks against the isolated packed shell fixture. */
export async function verifyShellBrowser(url, paths) {
  await browserCheck(url, paths, async ({ call, evaluate, target }) => {
    const measured = await evaluate(`(() => {
      const nav = document.querySelector(".culina-navigation");
      const active = nav.querySelector('[aria-current="page"]');
      const navStyle = getComputedStyle(nav);
      const activeStyle = getComputedStyle(active);
      const luminance = color => color.match(/[\\d.]+/g).slice(0, 3)
        .map(v => Number(v) / 255)
        .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        .reduce((sum, v, index) => sum + v * [0.2126, 0.7152, 0.0722][index], 0);
      const ratio = (a, b) => {
        const values = [luminance(a), luminance(b)].sort((x, y) => x - y);
        return (values[1] + 0.05) / (values[0] + 0.05);
      };
      return {
        active: active.getAttribute("href"),
        navContrast: ratio(navStyle.color, navStyle.backgroundColor),
        activeContrast: ratio(activeStyle.color, activeStyle.backgroundColor),
        targets: [...nav.querySelectorAll("a")].every(a => a.getBoundingClientRect().height >= 44),
        main: document.querySelectorAll("main").length,
        headings: document.querySelectorAll("h1").length,
      };
    })()`);
    assert.equal(measured.active, new URL(target).pathname, "The actual route is current");
    assert.ok(measured.navContrast >= 4.5, "Navigation text contrast");
    assert.ok(measured.activeContrast >= 4.5, "Active navigation text contrast");
    assert.equal(measured.targets, true, "Navigation targets are at least 44px high");
    assert.equal(measured.main, 1, "One main landmark");
    assert.equal(measured.headings, 1, "One page heading");

    await call("Page.bringToFront");
    async function key(key, modifiers = 0) {
      const code = key === "Tab" ? 9 : 13;
      for (const type of ["rawKeyDown", "keyUp"])
        await call("Input.dispatchKeyEvent", {
          type,
          key,
          code: key,
          windowsVirtualKeyCode: code,
          modifiers,
        });
    }
    await key("Tab");
    assert.equal(await evaluate('document.activeElement.matches(".culina-skip")'), true);
    assert.equal(await evaluate('document.activeElement.matches(":focus-visible")'), true);
    await key("Tab");
    assert.equal(await evaluate('document.activeElement.matches(".culina-navigation a")'), true);
    assert.ok(
      await evaluate("parseFloat(getComputedStyle(document.activeElement).outlineWidth) >= 3"),
    );
    await key("Tab", 8); // Shift+Tab returns to the skip link.
    assert.equal(await evaluate('document.activeElement.matches(".culina-skip")'), true);
    await key("Enter");
    assert.equal(
      await evaluate('document.activeElement.matches(".culina-dashboard > .admin-content")'),
      true,
      "Skip link moves keyboard focus to main content",
    );
  });
}
