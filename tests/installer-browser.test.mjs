import { test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { browserCheck, checkSemantics, keyPress, reviewWidths } from "../reference/browser.mjs";
import { page, style } from "../installer/view.mjs";

test(
  "installer fits narrow screens, has named controls and visible keyboard focus",
  {
    skip: !process.env.CULINA_CHROME && "Set CULINA_CHROME to a Chromium executable",
  },
  async (t) => {
    const steps = ["", "database", "confirm", "ready"];
    const server = createServer((req, res) => {
      if (req.url === "/style.css")
        return res.writeHead(200, { "Content-Type": "text/css" }).end(style);
      const step = req.url.slice(1);
      if (!steps.includes(step)) return res.writeHead(404).end();
      const flow = {
        step,
        state: "synthetic",
        orgName: "Willow Pantry",
        projects: [{ id: "a-long-synthetic-project-name-123456", name: "Willow Pantry" }],
        job: {
          host: "willow.example",
          account: "willow",
          project: "a-long-synthetic-project-name-123456",
          branch: "br-pantry",
        },
        projectName: "Willow Pantry",
      };
      res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end(page({}, step ? flow : undefined));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    await browserCheck(
      "http://127.0.0.1:" + server.address().port,
      steps,
      async (ctx) => {
        await checkSemantics(ctx);
        await keyPress(ctx.call, "Tab");
        assert.ok(await ctx.evaluate("document.activeElement.matches(':focus-visible')"));
        assert.ok(
          await ctx.evaluate(
            `[...document.querySelectorAll('select,button,a,.agree')].every(el=>el.getBoundingClientRect().height>=44)`,
          ),
        );
      },
      { widths: reviewWidths, storefront: true, reducedMotion: true },
    );
  },
);
