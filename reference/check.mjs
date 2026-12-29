import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  browserCheck,
  checkSemantics,
  checkSkip,
  keyPress,
  reviewWidths,
  until,
} from "./browser.mjs";

async function checkEditFocus({ call, evaluate, target, width }) {
  const view = new URL(target).searchParams.get("view");
  const cancel = {
    ingredients: "Back to ingredients",
    barcodes: "Clear editor",
    suppliers: "Cancel editing",
  }[view];
  if (!cancel) return;
  const trigger = '.culina-table button[aria-label^="Edit "]';
  const onTrigger = `document.activeElement === document.querySelector(${JSON.stringify(trigger)})`;
  async function tabTo(condition, label) {
    for (let i = 0; i < 16; i++) {
      await keyPress(call, "Tab");
      if (await evaluate(condition)) return;
    }
    assert.fail(view + " at " + width + " cannot tab to " + label);
  }
  await evaluate('document.querySelector(".culina-table").focus()');
  assert.ok(
    await evaluate('document.activeElement.matches(".culina-table")'),
    view + " table focus",
  );
  if (width === 320) {
    await keyPress(call, "ArrowRight");
    await until(
      () => evaluate("document.activeElement.scrollLeft > 0"),
      "scroll " + view + " table",
      15,
    );
  }
  await tabTo(onTrigger, "Edit");
  await keyPress(call, "Enter");
  const cancelText = JSON.stringify(cancel);
  await until(
    () =>
      evaluate(`[...document.querySelectorAll("button")].some(b=>b.textContent===${cancelText})`),
    "activate " + view + " Edit button at " + width,
    15,
  );
  await until(
    () => evaluate('document.activeElement.matches("h2:focus-visible")'),
    "focus " + view + " editor heading at " + width,
    15,
  );
  if (view !== "ingredients")
    assert.equal(
      await evaluate("document.activeElement.textContent"),
      view === "barcodes" ? "Update container" : "Edit supplier",
    );
  await tabTo(
    `document.activeElement.matches("button:focus-visible") && document.activeElement.textContent===${cancelText}`,
    cancel,
  );
  await keyPress(call, "Enter");
  await until(
    () =>
      evaluate(
        view === "ingredients"
          ? 'document.activeElement.matches("h2") && document.activeElement.textContent.includes("Active ingredients")'
          : onTrigger,
      ),
    "return from " + view + " editor",
    15,
  );
}

export async function verify(
  { url, modules, publicView, invalidations, basePath, brand, presentation, category },
  profile,
  { shell = false } = {},
) {
  const full = shell ? profile === "truck" : profile === "bakery";
  const route = (path) => basePath + "/" + path;
  assert.deepEqual(
    modules,
    full
      ? ["overview", "inventory", "purchasing", "recipes", "costing", "production", "catalog"]
      : ["overview", "inventory", "recipes"],
  );
  const read = async (path) => {
    const response = await fetch(
      url + (path === "client.css" || path === "client.js" ? "/" + path : route(path)),
    );
    assert.equal(response.status, 200, path);
    return response.text();
  };
  const screens = {
    overview: "culina-metrics",
    inventory: full ? "Bread flour" : "Rolled oats",
    "inventory?view=barcodes": "GRAIN-1",
    "inventory?view=ingredients": "grain",
    "inventory?view=counts": "Start count",
    recipes: full ? "Flatbread" : "Oat bites",
    ...(full
      ? {
          purchasing: "Willow Mill",
          "purchasing?view=suppliers": "Willow Mill",
          production: "Frozen cost",
          costing: "Sample invoice",
          catalog: "Saturday Market",
        }
      : {}),
  };
  for (const [path, marker] of Object.entries(screens)) {
    const page = await read(path);
    assert.ok(page.includes(marker), path + " missing " + marker);
    if (shell) {
      assert.match(page, /class="culina-shell"/);
      assert.ok(page.includes(brand));
      assert.ok(!page.includes(full ? "Juniper Hearth Bakery" : "Copper Trail Food Truck"));
      assert.ok(page.includes(presentation.logo));
      assert.doesNotMatch(page, /DATABASE_URL|manager_accounts|enabledModules|authorizeExtension/);
      assert.equal((await fetch(url + presentation.logo)).status, 200);
    }
    assert.doesNotMatch(page, /Unable to load|data-state="error"/);
    assert.equal(page.split("</nav>")[0].match(/aria-current="page"/g)?.length, 1);
    for (const key of modules) assert.ok(page.includes('href="' + route(key) + '"'));
  }
  if (shell) {
    assert.equal((await fetch(url + "/overview")).status, 404);
    assert.equal(
      (await fetch(url + (full ? "/kitchen" : "/operations") + "/overview")).status,
      404,
    );
    if (full) {
      assert.match(await read("catalog"), /Menu and events/);
      const day = new Intl.DateTimeFormat("sv-SE", { timeZone: presentation.timeZone }).format(
        new Date(),
      );
      assert.ok((await read("costing")).includes('value="' + day + '"'));
    } else assert.match(await read("recipes"), /Recipe book/);
  }
  if (process.env.CULINA_CHROME)
    await browserCheck(
      url,
      Object.keys(screens).map((path) => route(path).slice(1)),
      shell
        ? async ({ call, evaluate, target, width }) => {
            assert.equal(await evaluate('!!document.querySelector(".culina-shell")'), true);
            await checkSemantics({ call, evaluate, target });
            if (target.endsWith("/overview")) await checkSkip({ call, evaluate }, ".culina-skip");
            await checkEditFocus({ call, evaluate, target, width });
            const contrast = await evaluate(`(() => {
              const nav = document.querySelector(".culina-navigation");
              const active = nav.querySelector("[aria-current=page]");
              const lum = color => {
                const channel = color.match(/\\d+/g).slice(0, 3).map(Number).map(n => n / 255).map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4);
                return .2126 * channel[0] + .7152 * channel[1] + .0722 * channel[2];
              };
              return [nav, active].map(el => {
                const s = getComputedStyle(el), a = lum(s.color), b = lum(s.backgroundColor);
                return (Math.max(a,b) + .05) / (Math.min(a,b) + .05);
              });
            })()`);
            assert.ok(contrast.every((ratio) => ratio >= 4.5));
            assert.equal(
              await evaluate('document.querySelector(".culina-logo").naturalWidth > 0'),
              true,
            );
            if (target.includes("view=ingredients")) {
              await evaluate(
                '[...document.querySelectorAll("button")].find(b => b.textContent === "Add ingredient").click()',
              );
              for (let i = 0; i < 20; i++) {
                if (await evaluate('!!document.querySelector("select[name=preferred_unit]")'))
                  break;
                await new Promise((resolve) => setTimeout(resolve, 50));
              }
              assert.equal(
                await evaluate('document.querySelector("select[name=preferred_unit]").value'),
                full ? "lb" : "g",
              );
            }
            if (target.endsWith("/recipes")) {
              // Scale a read preview using the existing reader; print styling must hide the shell.
              await evaluate(`(() => {
        const expand = document.querySelector(".rc-mobile");
        if (getComputedStyle(expand).display !== "none" && expand.getAttribute("aria-expanded") === "false") expand.click();
        [...document.querySelectorAll(".rc-presets button")].find(b => b.textContent === "2×").click();
      })()`);
              for (let i = 0; i < 20; i++) {
                if (
                  await evaluate(
                    'document.querySelector(".rc-readable").textContent.includes("200 g")',
                  )
                )
                  break;
                await new Promise((resolve) => setTimeout(resolve, 50));
              }
              assert.equal(
                await evaluate(
                  'document.querySelector(".rc-readable").textContent.includes("200 g")',
                ),
                true,
              );
              assert.equal(
                await evaluate(
                  '[...document.querySelectorAll("button")].some(b => b.textContent === "Print ' +
                    (full ? "3 × 5" : "4 × 6") +
                    '" && !b.disabled)',
                ),
                true,
              );
              await call("Emulation.setEmulatedMedia", { media: "print" });
              try {
                assert.equal(
                  await evaluate(
                    'getComputedStyle(document.querySelector(".culina-navigation")).display',
                  ),
                  "none",
                );
                assert.equal(
                  await evaluate('getComputedStyle(document.querySelector(".admin-top")).display'),
                  "none",
                );
                assert.equal(
                  await evaluate(
                    'getComputedStyle(document.querySelector(".rc-print")).visibility',
                  ),
                  "visible",
                );
                if (width === 1280) {
                  const { data } = await call("Page.printToPDF", { preferCSSPageSize: true });
                  const pdf = Buffer.from(data, "base64").toString("latin1");
                  // The short seeded recipe fits exactly one configured landscape index card.
                  assert.match(
                    pdf,
                    full ? /\/MediaBox\s*\[0 0 360 216\]/ : /\/MediaBox\s*\[0 0 432 288\]/,
                  );
                  assert.match(pdf, /\/Count 1\b/);
                }
              } finally {
                await call("Emulation.setEmulatedMedia", { media: "screen" });
              }
            }
          }
        : undefined,
      shell ? { widths: reviewWidths, reducedMotion: true } : {},
    );
  else console.log("Chromium checks skipped (set CULINA_CHROME).");
  assert.match(await read("client.css"), /culina-navigation/);
  assert.doesNotMatch(
    await read("client.js"),
    /manager_accounts|inventory_balances|DATABASE_URL|node:crypto/,
  );
  const send = (command, fields, origin = url) =>
    fetch(url + "/command", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({
        command,
        input: command === "recipe" ? fields : Object.entries(fields),
      }),
    });
  const change = {
    operation: randomUUID(),
    ingredient: "grain",
    kind: "receive",
    quantity: "80",
    unit: "g",
    reason: "Test receipt",
  };
  assert.equal((await send("movement", change, "https://example.invalid")).status, 403);
  const before = invalidations.length;
  assert.equal((await (await send("movement", { ...change, quantity: "-80" })).json()).ok, false);
  assert.equal(invalidations.length, before);
  assert.match(await read("inventory"), /2500/);
  for (let i = 0; i < 2; i++)
    assert.equal((await (await send("movement", change)).json()).ok, true);
  assert.equal((await (await send("movement", { ...change, quantity: "90" })).json()).ok, false);
  assert.deepEqual(invalidations.at(-1), {
    modules: ["inventory", "overview"],
    publicChanged: false,
  });
  assert.match(await read("inventory"), /2580/);
  const submit = async (command, fields) => {
    const result = await (await send(command, fields)).json();
    assert.equal(result.ok, true, command + " " + result.message);
    return result;
  };
  const count = await submit("start", { notes: "Reference count" });
  const scan = { session_id: count.id, scan_id: randomUUID(), barcode: "GRAIN-1" };
  await submit("scan", scan);
  await submit("scan", scan);
  assert.match(await read("inventory?view=counts&id=" + count.id), /GRAIN-1/);
  await submit("finish", { session_id: count.id, mode: "cancel" });
  await submit("recipe", {
    intent: "create",
    revision: 0,
    body: {
      name: "Reference snack",
      category,
      yield: "2 pieces",
      portion: "1",
      equipment: "",
      prep: "",
      cook: "",
      method: "",
      storage: "",
      notes: "",
      allergenNote: "",
      steps: ["Mix."],
      lines: [{ ingredientId: "grain", recipeId: "", label: "Grain", amount: "100 g", stage: "" }],
    },
  });
  assert.match(await read("recipes"), /Reference snack/);
  const draft = {
    kind: "market",
    date: "2032-06-01",
    start: "08:00",
    end: "12:00",
    name: "River Day",
    address: "River Park",
  };
  const saved = await (await send("draft", draft)).json();
  assert.equal(saved.ok, full);
  if (full) {
    assert.deepEqual(await publicView(), { markets: [], products: [] });
    await submit("publish", { id: saved.id, revision: "1" });
    assert.match(await read("catalog"), /River Day/);
    assert.deepEqual((await publicView()).markets, [
      {
        name: draft.name,
        address: draft.address,
        date: draft.date,
        start: draft.start,
        end: draft.end,
      },
    ]);
    await submit("withdraw", { id: saved.id, revision: "2" });
    assert.deepEqual((await publicView()).markets, []);
    const product = {
      kind: "product",
      name: "Reviewed pair",
      description: "Synthetic public description",
      category: "Bakery",
      recipe: "base",
      price2: "5.25",
    };
    assert.equal((await (await send("draft", { ...product, price2: "-3" })).json()).ok, false);
    const listing = await submit("draft", product);
    assert.deepEqual((await publicView()).products, []);
    await submit("publish", { id: listing.id, revision: "1" });
    const [published] = (await publicView()).products;
    assert.equal(published.name, product.name);
    assert.equal(published.variants[0].priceCents, 525);
    assert.doesNotMatch(JSON.stringify(published), /recipeId|approval|revision|Sample invoice/);
    assert.equal(
      (
        await (
          await send("draft", { ...product, id: listing.id, revision: "1", price2: "9" })
        ).json()
      ).ok,
      false,
    );
    assert.equal((await publicView()).products[0].variants[0].priceCents, 525);
    await submit("draft", { ...product, id: listing.id, revision: "2", price2: "6" });
    assert.deepEqual((await publicView()).products, []);
    assert.equal(invalidations.at(-1).publicChanged, true);
    await submit("publish", { id: listing.id, revision: "3" });
    assert.equal((await publicView()).products[0].variants[0].priceCents, 600);
    assert.match(await read("costing?id=base&day=2019-01-01&runs=1"), /Cost incomplete/);
    assert.doesNotMatch(await read("costing?id=base&day=2019-01-01&runs=1"), /Price scenario/);
    assert.match(
      await read("costing?id=base&day=2021-01-01&runs=0"),
      /Check the recipe, date and batch count/,
    );
    await submit("supplier", { name: "Birch Supply" });
    assert.match(await read("purchasing?view=suppliers"), /Birch Supply/);
    const order = await submit("order", {
      supplier_id: "00000000-0000-4000-8000-000000000001",
      ingredient_id: "grain",
      quantity_ordered: "1",
      order_unit: "kg",
      unit_price: "4",
    });
    await submit("transition", { id: order.id, target: "submitted" });
    const detail = await read("purchasing?id=" + order.id);
    assert.match(detail, /Confirm delivery/);
    const line = detail.match(/name="line_id" value="([^"]+)"/)?.[1];
    assert.ok(line);
    const receipt = {
      order_id: order.id,
      receipt_id: randomUUID(),
      reference: "REF-1",
      line_id: line,
      quantity: "1",
      price: "4",
    };
    await submit("receive", receipt);
    await submit("receive", receipt);
    assert.equal((await (await send("receive", { ...receipt, quantity: "2" })).json()).ok, false);
    assert.match(await read("inventory"), /3580/);
    assert.deepEqual(invalidations.at(-1), {
      modules: ["purchasing", "overview", "inventory", "costing"],
      publicChanged: false,
    });
    const batch = "00000000-0000-4000-8000-000000000002";
    await submit("batch", { intent: "pack", id: batch, prepared: "2", pack2: "1", loose: "0" });
    assert.match(await read("production"), /· packed ·/);
    await submit("batch", {
      intent: "close",
      id: batch,
      pack2: "1",
      sampled: "0",
      wasted: "0",
      remaining: "0",
    });
    assert.match(await read("production"), /· closed ·/);
  } else {
    const before = invalidations.length;
    for (const [command, fields] of [
      ["supplier", { name: "Disabled supplier" }],
      ["order", { supplier_id: "not-enabled" }],
      ["batch", { intent: "plan" }],
      ["publish", { id: randomUUID(), revision: "1" }],
    ])
      assert.equal((await (await send(command, fields)).json()).ok, false);
    assert.equal(invalidations.length, before);
    for (const key of ["catalog", "purchasing", "production", "costing"]) {
      assert.equal((await fetch(url + route(key))).status, 404);
      assert.ok(!(await read("overview")).includes('href="' + route(key) + '"'));
    }
  }
  console.log(
    "Verified packed reference",
    shell ? "shared dashboard" : "legacy UI",
    profile,
    modules.join(", "),
  );
}
