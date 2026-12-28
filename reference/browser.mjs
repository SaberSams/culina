// Real Chromium layout checks using its local DevTools protocol; no browser library required.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

async function until(read, description, attempts = 100) {
  for (let i = 0; i < attempts; i++) {
    const result = await read();
    if (result) return result;
    await delay(100);
  }
  throw Error("Timed out: " + description);
}
export async function browserCheck(
  url,
  paths,
  inspect,
  { chrome = process.env.CULINA_CHROME, prepare, storefront = false } = {},
) {
  const dir = await mkdtemp(join(tmpdir(), "culina-chrome-"));
  const browser = spawn(
    chrome,
    [
      "--headless",
      "--disable-dev-shm-usage",
      "--disable-background-networking",
      "--disable-component-update",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      "--remote-debugging-address=127.0.0.1",
      "--user-data-dir=" + dir,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  // Capture only startup diagnostics, before visiting any application URL.
  let diagnostics = "";
  const capture = (chunk) => {
    diagnostics = (diagnostics + chunk).slice(-2000);
  };
  browser.stderr.on("data", capture);
  let startupError;
  browser.once("error", (err) => {
    startupError = err;
  });
  let socket;
  try {
    const port = await until(
      async () => {
        if (startupError) throw startupError;
        if (browser.exitCode !== null || browser.signalCode)
          throw Error("Chromium exited early with " + (browser.signalCode ?? browser.exitCode));
        return readFile(join(dir, "DevToolsActivePort"), "utf8").then(
          (s) => s.split("\n")[0],
          () => null,
        );
      },
      "Chromium startup",
      300,
    ).catch((error) => {
      if (diagnostics) console.error(diagnostics.trim());
      throw error;
    });
    browser.stderr.off("data", capture);
    const pages = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
    socket = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    const pending = new Map();
    const exceptions = [];
    let id = 0;
    socket.addEventListener("message", (event) => {
      const data = JSON.parse(event.data);
      if (data.method === "Runtime.exceptionThrown")
        exceptions.push(data.params.exceptionDetails.text);
      const work = pending.get(data.id);
      if (work) {
        pending.delete(data.id);
        data.error ? work.reject(Error(data.error.message)) : work.resolve(data.result);
      }
    });
    async function call(method, params = {}) {
      const current = ++id;
      const response = new Promise((resolve, reject) => pending.set(current, { resolve, reject }));
      socket.send(JSON.stringify({ id: current, method, params }));
      let timer;
      try {
        return await Promise.race([
          response,
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error(method + " timed out")), 10000);
          }),
        ]);
      } finally {
        clearTimeout(timer);
        pending.delete(current);
      }
    }
    await call("Runtime.enable");
    async function evaluate(expression) {
      const result = await call("Runtime.evaluate", { expression, returnByValue: true });
      return result.result.value;
    }
    if (prepare) await prepare(call);
    const selector = storefront ? ".storefront" : ".culina-dashboard";
    for (const width of [1280, 820, 390]) {
      await call("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      for (const path of paths) {
        const target = url + "/" + path;
        exceptions.length = 0;
        await call("Page.navigate", { url: target });
        await until(
          () =>
            evaluate(
              `location.href===${JSON.stringify(target)} && document.readyState==="complete" && !!document.querySelector(${JSON.stringify(selector)}) && [...document.querySelectorAll("[data-widget]")].every(n=>n.dataset.mounted==="true")`,
            ).catch((error) => {
              if (/context|navigation/i.test(error.message)) return false;
              throw error;
            }),
          "render " + path,
        );
        const measured = await evaluate(
          `({viewport:innerWidth,scroll:document.documentElement.scrollWidth,active:document.querySelectorAll(".culina-navigation [aria-current=page]").length,mode:document.querySelector(".culina-navigation")&&getComputedStyle(document.querySelector(".culina-navigation")).flexDirection})`,
        );
        assert.equal(measured.viewport, width);
        assert.ok(
          measured.scroll <= width + 1,
          path + " overflows " + width + ": " + measured.scroll,
        );
        if (!storefront) {
          assert.equal(measured.active, 1);
          assert.equal(measured.mode, width > 960 ? "column" : "row");
        }
        if (inspect) await inspect({ call, evaluate, target, width });
        assert.deepEqual(exceptions, [], path + " browser exceptions");
      }
    }
    console.log("Chromium checked " + paths.length + " screens at 1280, 820 and 390 CSS pixels");
  } finally {
    socket?.close();
    browser.kill();
    await delay(500);
    await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
}
