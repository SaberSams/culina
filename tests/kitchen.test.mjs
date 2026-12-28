import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { renderToStaticMarkup } from "react-dom/server";
import { initialize, provision } from "@sabersams/culina-db/migrations";
import { renderModule, submitModule } from "@sabersams/culina-ui/modules";
import { createKitchen } from "@sabersams/culina-kitchen";
import { validateOrder } from "@sabersams/culina-kitchen/purchase-order-validation";
import { allergensFor } from "@sabersams/culina-kitchen/cards";

const locationId = "bakery",
  actor = "12345",
  categories = ["cookies", "fillings"];
test("invalid stock settings and conflicting category prefixes fail before IO", () => {
  for (const bad of [
    { locationId: "wrong location" },
    { categories: ["cookies", "Cakes"] },
    { categories: [] },
  ]) {
    assert.throws(() => createKitchen({ locationId, categories, ...bad }));
  }
});
test("bakery stock, receiving, staged counts and nested cards share one independent database", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await initialize(db);
  await provision(db, { locationId, locationName: "Test kitchen", ownerGithubId: actor });
  const query = async (text, params = []) => {
    const result = await db.query(text, params);
    return { ...result, rowCount: result.rows.length || result.affectedRows };
  };
  const rows = async (...args) => (await query(...args)).rows;
  const sql = (parts, ...values) =>
    rows(
      parts.reduce((s, p, i) => s + "$" + i + p),
      values,
    );
  sql.query = rows;
  sql.transaction = (queries) => Promise.all(queries);
  const settings = {
    categories,
    locationId,
    db: {
      sql: () => sql,
      pool: () => ({ connect: async () => ({ query, release() {} }), async end() {} }),
    },
  };
  const kitchen = createKitchen(settings);
  const form = new FormData();
  for (const [name, value] of Object.entries({
    intent: "create",
    name: "Flour",
    category: "Pantry",
    preferred_unit: "g",
    par: "3000",
    reorder: "1000",
    allergens: "Wheat",
    verified: "yes",
  }))
    form.set(name, value);
  await assert.rejects(
    createKitchen({ ...settings, locationId: "missing" }).saveIngredient(form, actor),
    /location/,
  );
  assert.equal((await kitchen.listIngredients()).length, 0);
  const ingredient = await kitchen.saveIngredient(form, actor);
  const opening = {
    ingredient,
    actor,
    quantity: "0",
    kind: "count",
    unit: "g",
    operation: randomUUID(),
    reason: "opening",
  };
  await kitchen.recordMovement(opening);
  const balance = async () => Number((await kitchen.inventoryDetails()).balances[0].quantity);
  await t.test(
    "movement retries preserve later stock and reject conflicting operations",
    async () => {
      const receive = { ...opening, operation: randomUUID(), kind: "receive", quantity: "5" };
      const use = { ...receive, operation: randomUUID(), kind: "use" };
      await assert.rejects(kitchen.recordMovement(use), /Movement rejected/);
      await kitchen.recordMovement(receive);
      await kitchen.recordMovement({
        ...receive,
        operation: receive.operation.toUpperCase(),
        quantity: "5.00",
      });
      await kitchen.recordMovement(opening);
      assert.equal(await balance(), 5);
      for (const change of [
        { ingredient: "other" },
        { quantity: "6" },
        { unit: "kg" },
        { reason: "different" },
        { kind: "adjust" },
      ]) {
        await assert.rejects(kitchen.recordMovement({ ...receive, ...change }), /already used/);
      }
      await assert.rejects(
        createKitchen({ ...settings, locationId: "other" }).recordMovement(receive),
        /already used/,
      );
      await db.query("UPDATE manager_accounts SET active=false WHERE github_id=$1", [actor]);
      await assert.rejects(kitchen.recordMovement(receive), /Owner not active/);
      await db.query("UPDATE manager_accounts SET active=true WHERE github_id=$1", [actor]);
      await kitchen.recordMovement(use);
      await kitchen.recordMovement(use);
      await kitchen.recordMovement(receive);
      assert.equal(await balance(), 0);
      assert.equal((await kitchen.inventoryDetails()).history.length, 3);
    },
  );
  await t.test("invalid movement quantities cannot change the balance or ledger", async () => {
    for (const kind of ["count", "adjust", "receive", "use", "waste"]) {
      for (const quantity of [
        "NaN",
        "Infinity",
        "-Infinity",
        "-1",
        "",
        " 1",
        "1\n",
        "1e2",
        "1.0000001",
        "12345678901",
        1,
        null,
      ]) {
        await assert.rejects(
          kitchen.recordMovement({ ...opening, kind, quantity, operation: randomUUID() }),
          /Invalid inventory quantity/,
        );
      }
      if (["receive", "use", "waste"].includes(kind))
        await assert.rejects(
          kitchen.recordMovement({ ...opening, kind, quantity: "0", operation: randomUUID() }),
          /Invalid inventory quantity/,
        );
    }
    assert.equal(await balance(), 0);
    assert.equal((await kitchen.inventoryDetails()).history.length, 3);
    await kitchen.recordMovement({ ...opening, quantity: "0.125", operation: randomUUID() });
    assert.equal(await balance(), 0.125);
    await kitchen.recordMovement({ ...opening, operation: randomUUID() });
  });
  const supplier = randomUUID();
  // Exercise the same guarded commands as the supplier screens, including revoked owners.
  const values = {
    name: "Mill",
    contact_name: "",
    email: "",
    phone: "",
    website: "",
    delivery_notes: "",
    notes: "",
  };
  assert.deepEqual(await kitchen.upsertSupplier("99", supplier, values), []);
  assert.equal((await kitchen.upsertSupplier(actor, supplier, values)).length, 1);
  assert.deepEqual(await kitchen.activateSupplier("99", supplier, false), []);
  assert.equal((await kitchen.linkSupplier(actor, supplier, ingredient, "SKU-01")).length, 1);
  assert.equal((await kitchen.preferSupplier(actor, ingredient, supplier)).length, 1);
  assert.equal((await kitchen.supplierDirectory()).ingredients[0].preferred_supplier_id, supplier);
  assert.deepEqual(await kitchen.clearPreferredSupplier("99", ingredient), []);
  assert.equal((await kitchen.clearPreferredSupplier(actor, ingredient)).length, 1);
  assert.equal((await kitchen.supplierDirectory()).ingredients[0].preferred_supplier_id, null);
  await assert.rejects(kitchen.updatePreferredUnit("99", ingredient, "kg"));
  await kitchen.updatePreferredUnit(actor, ingredient, "kg");
  assert.equal(await balance(), 0);
  await kitchen.updatePreferredUnit(actor, ingredient, "g");
  const physical = createKitchen({ ...settings, countPolicy: "physical" });
  const spot = await physical.createCountSession(actor, "Spot count");
  assert.equal((await physical.readCountSession(spot)).session.shift_close, false);
  const draft = {
    supplier_id: supplier,
    destination_location_id: locationId,
    notes: "",
    expected_at: null,
    items: [
      { ingredient_id: ingredient, quantity_ordered: "2", unit_price: "3", order_unit: "kg" },
    ],
  };
  const raw = { ...draft, destination_location_id: undefined };
  assert.deepEqual(kitchen.validateOrder(raw), draft);
  assert.deepEqual(validateOrder(draft), draft);
  assert.throws(() => validateOrder(raw), /destination/);
  const other = createKitchen({ ...settings, locationId: "truck" });
  assert.equal(other.validateOrder(raw).destination_location_id, "truck");
  assert.throws(() => other.validateOrder(draft), /destination/);
  await assert.rejects(
    kitchen.writePurchaseOrder({ actor, draft: other.validateOrder(raw) }),
    /location/,
  );
  await t.test("database order writes revalidate quantity, price and duplicate lines", async () => {
    for (const item of [
      { ...draft.items[0], quantity_ordered: "1.0001" },
      { ...draft.items[0], quantity_ordered: "NaN" },
      { ...draft.items[0], unit_price: "NaN" },
      { ...draft.items[0], unit_price: "0.00001" },
    ]) {
      await assert.rejects(
        kitchen.writePurchaseOrder({ actor, draft: { ...draft, items: [item] } }),
      );
    }
    await assert.rejects(
      kitchen.writePurchaseOrder({
        actor,
        draft: { ...draft, items: [draft.items[0], draft.items[0]] },
      }),
      /only once/,
    );
    assert.equal((await kitchen.purchaseOrderList()).length, 0);
  });
  const id = await kitchen.writePurchaseOrder({ actor, draft: kitchen.validateOrder(raw) });
  await assert.rejects(other.changePurchaseOrderStatus(id, "submitted", actor), /not found/);
  await kitchen.changePurchaseOrderStatus(id, "submitted", actor);
  const line = (await kitchen.purchaseOrderDetail(id)).items[0];
  const receipt = {
    actor,
    id,
    receipt: randomUUID(),
    reference: "test",
    notes: "",
    lines: [{ id: line.id, quantity: "1", price: "3" }],
  };
  await t.test(
    "invalid receipt prices and quantities never create a receipt or stock movement",
    async () => {
      for (const change of [
        { price: "NaN" },
        { price: "0.00001" },
        { price: "-1" },
        { quantity: "0.0001" },
        { quantity: "1e0" },
      ]) {
        await assert.rejects(
          kitchen.receiveOrder({ ...receipt, lines: [{ ...receipt.lines[0], ...change }] }),
        );
      }
      assert.equal((await kitchen.purchaseOrderDetail(id)).receipts.length, 0);
      assert.equal(await balance(), 0);
    },
  );
  const rejectStale = async (session) => {
    const before = await kitchen.inventoryDetails();
    await assert.rejects(physical.closeCount(session, actor, "complete"), /Inventory changed/);
    assert.equal((await physical.readCountSession(session)).session.status, "open");
    assert.equal(await physical.closeCount(session, actor, "cancel"), 0);
    assert.deepEqual(await kitchen.inventoryDetails(), before);
  };
  await t.test(
    "receipt and reversal each invalidate counts even when stock returns to its starting quantity",
    async () => {
      const beforeReceipt = await physical.createCountSession(actor, "Before receipt");
      await kitchen.receiveOrder(receipt);
      await kitchen.receiveOrder(receipt);
      assert.equal(await balance(), 1000);
      // Entering the first amount after the delivery must not reset the baseline.
      await physical.saveLooseCount(beforeReceipt, ingredient, "1", "g", actor);
      await rejectStale(beforeReceipt);
      const beforeReversal = await physical.createCountSession(actor, "Before reversal");
      await physical.saveLooseCount(beforeReversal, ingredient, "1", "g", actor);
      await kitchen.adjustDelivery({ id, actor, receipt: receipt.receipt, reason: "Correction" });
      assert.equal(await balance(), 0);
      await rejectStale(beforeReversal);
      // The first spot count now sees the same quantity it started with.
      await physical.saveLooseCount(spot, ingredient, "1", "g", actor);
      await assert.rejects(physical.closeCount(spot, actor, "complete"), /Inventory changed/);
      await kitchen.receiveOrder({ ...receipt, receipt: randomUUID(), reference: "replacement" });
      assert.equal(await balance(), 1000);
    },
  );
  await kitchen.registerBarcode(
    {
      barcode: "12345678",
      ingredient_id: ingredient,
      name: "Flour bag",
      package_quantity: "2",
      package_unit: "kg",
    },
    actor,
  );
  const session = await kitchen.createCountSession(actor, "Closing"),
    scan = randomUUID();
  await t.test(
    "all count mutations require an active owner and the configured location",
    async () => {
      await db.exec(
        "INSERT INTO manager_accounts(github_id,role) VALUES ('99','owner'),('98','manager'),('97','employee'); INSERT INTO locations(id,name) VALUES ('other','Other')",
      );
      const other = createKitchen({ ...settings, locationId: "other" });
      const pkg = {
        barcode: "ABC123",
        ingredient_id: ingredient,
        name: "Other package",
        package_quantity: "0.25",
        package_unit: "g",
      };
      const mutations = (k, who) => [
        () => k.scanContainer(session, randomUUID(), "12345678", who),
        () => k.undoScan(session, scan, who),
        () => k.saveLooseCount(session, ingredient, "0.125", "g", who),
        () => k.closeCount(session, who, "complete"),
        () => k.closeCount(session, who, "cancel"),
      ];
      for (const who of ["99", "98", "97", "96"]) {
        for (const mutate of mutations(kitchen, who)) await assert.rejects(mutate());
      }
      for (const mutate of mutations(other, actor)) await assert.rejects(mutate());
      await assert.rejects(other.createCountSession(actor, "Other"));
      await assert.rejects(other.registerBarcode(pkg, actor));
      await assert.rejects(other.setBarcodeActive("12345678", false, actor));
      for (const change of ["active=false", "role='manager'"]) {
        await db.exec("UPDATE manager_accounts SET " + change + " WHERE github_id='12345'");
        for (const mutate of mutations(kitchen, actor)) await assert.rejects(mutate());
        await assert.rejects(kitchen.createCountSession(actor, "Unauthorized"));
        await assert.rejects(kitchen.registerBarcode(pkg, actor));
        await assert.rejects(kitchen.setBarcodeActive("12345678", false, actor));
        await db.exec(
          "UPDATE manager_accounts SET active=true,role='owner' WHERE github_id='12345'",
        );
      }
      for (const quantity of ["NaN", "Infinity", "-1", "1e3", "0.0000001", "", null]) {
        await assert.rejects(
          kitchen.saveLooseCount(session, ingredient, quantity, "g", actor),
          /Invalid inventory quantity/,
        );
        await assert.rejects(
          kitchen.registerBarcode({ ...pkg, package_quantity: quantity }, actor),
          /Invalid inventory quantity/,
        );
      }
      await assert.rejects(
        kitchen.registerBarcode({ ...pkg, package_quantity: "0" }, actor),
        /Invalid inventory quantity/,
      );
      await assert.rejects(kitchen.closeCount(session, actor, "typo"), /Invalid count action/);
      const detail = await kitchen.readCountSession(session);
      assert.equal(detail.session.status, "open");
      assert.deepEqual(detail.scans, []);
      assert.deepEqual(detail.manual, []);
      assert.equal(await balance(), 1000);
      await kitchen.saveLooseCount(session, ingredient, "0", "g", actor);
      await kitchen.saveLooseCount(session, ingredient, "0.125", "g", actor);
      assert.equal(
        Number((await kitchen.readCountSession(session)).manual[0].quantity_base),
        0.125,
      );
      await kitchen.registerBarcode(pkg, actor);
    },
  );
  await kitchen.scanContainer(session, scan, "12345678", actor);
  assert.equal(
    (await kitchen.scanContainer(session.toUpperCase(), scan, "12345678", actor)).duplicate,
    true,
  );
  await assert.rejects(
    physical.scanContainer(spot, scan, "12345678", actor),
    /Scan identifier conflict/,
  );
  assert.deepEqual((await physical.readCountSession(spot)).scans, []);
  assert.equal(await physical.closeCount(spot, actor, "cancel"), 0);
  await db.exec("UPDATE manager_accounts SET active=false WHERE github_id='12345'");
  await assert.rejects(kitchen.scanContainer(session, scan, "12345678", actor));
  await assert.rejects(kitchen.undoScan(session, scan, actor));
  await db.exec("UPDATE manager_accounts SET active=true WHERE github_id='12345'");
  const extra = randomUUID();
  await kitchen.scanContainer(session, extra, "12345678", actor);
  await kitchen.undoScan(session, extra, actor);
  await kitchen.saveLooseCount(session, ingredient, "75", "g", actor);
  assert.equal(await balance(), 1000);
  const competing = await physical.createCountSession(actor, "Overlapping count");
  await physical.saveLooseCount(competing, ingredient, "1", "g", actor);
  await kitchen.closeCount(session, actor, "complete");
  assert.equal(await balance(), 2075);
  await rejectStale(competing);

  await t.test(
    "a spot count ignores other balances and rejects a same-value write to counted stock",
    async () => {
      form.set("name", "Yeast");
      const yeast = await kitchen.saveIngredient(form, actor);
      const untouched = await physical.createCountSession(actor, "Flour only");
      await physical.saveLooseCount(untouched, ingredient, "2075", "g", actor);
      await kitchen.recordMovement({ ...opening, ingredient: yeast, operation: randomUUID() });
      assert.equal(await physical.closeCount(untouched, actor, "complete"), 1);

      const overlap = await physical.createCountSession(actor, "Both");
      await physical.saveLooseCount(overlap, ingredient, "99", "g", actor);
      await physical.saveLooseCount(overlap, yeast, "99", "g", actor);
      await kitchen.recordMovement({ ...opening, ingredient: yeast, operation: randomUUID() });
      await rejectStale(overlap);
    },
  );
  const body = {
    name: "Filling",
    category: "fillings",
    yield: "12",
    portion: "1",
    equipment: "",
    prep: "",
    cook: "",
    method: "",
    storage: "",
    notes: "",
    allergenNote: "",
    steps: ["Mix."],
    lines: [{ ingredientId: ingredient, recipeId: "", label: "Flour", amount: "100 g", stage: "" }],
  };
  const base = await kitchen.saveCard({ intent: "create", body }, actor);
  const photo = Buffer.from("ffd8ffe0ffd9", "hex");
  const cookie = await kitchen.saveCard(
    {
      intent: "create",
      photo: photo.toString("base64"),
      body: {
        ...body,
        category: "cookies",
        name: "Cookie",
        lines: [{ ...body.lines[0], ingredientId: "", recipeId: base.id, label: "Filling" }],
      },
    },
    actor,
  );
  assert.equal(cookie.reference, "C-00");
  assert.equal(base.reference, "F-00");
  assert.deepEqual(Buffer.from(await kitchen.readPhoto(cookie.id)), photo);
  const cards = await kitchen.listCards();
  assert.deepEqual(allergensFor(cookie.body, cards, await kitchen.listIngredients()), {
    names: ["wheat"],
    pending: [],
  });
  assert.deepEqual(allergensFor(cookie.body, cards, []).pending, ["Flour"]);
  await assert.rejects(
    kitchen.saveCard(
      {
        ...base,
        intent: "edit",
        body: { ...body, lines: [{ ...cookie.body.lines[0], recipeId: cookie.id }] },
      },
      actor,
    ),
    /itself/,
  );
  assert.equal(await balance(), 2075);
  await t.test(
    "active recipes protect ingredients and archived cards require active links on restore",
    async () => {
      form.set("name", "Sugar");
      const sugar = await kitchen.saveIngredient(form, actor);
      const card = await kitchen.saveCard(
        {
          intent: "create",
          body: {
            ...body,
            name: "Syrup",
            lines: [{ ...body.lines[0], label: "Sugar", ingredientId: sugar }],
          },
        },
        actor,
      );
      const change = async (intent) => {
        const row = (await kitchen.listIngredients()).find((i) => i.id === sugar);
        const data = new FormData();
        data.set("id", sugar);
        data.set("intent", intent);
        data.set("revision", String(row.revision));
        return kitchen.saveIngredient(data, actor);
      };
      await assert.rejects(change("archive"), new RegExp(card.reference));
      const archived = await kitchen.saveCard({ ...card, intent: "archive" }, actor);
      await change("archive");
      const restore = () => kitchen.saveCard({ ...archived, intent: "restore" }, actor);
      await assert.rejects(restore(), /archived ingredients/);
      await change("restore");
      assert.equal((await restore()).archived, false);
      // Simulate an existing broken subrecipe from before the archive guard.
      await query("UPDATE ingredient_catalog SET archived=true WHERE id=$1", [sugar]);
      const parent = { ...cookie.body, lines: [{ ...cookie.body.lines[0], recipeId: card.id }] };
      await assert.rejects(
        kitchen.saveCard({ intent: "create", body: parent }, actor),
        /archived ingredients/,
      );
    },
  );

  await t.test("dashboard submissions use the scoped kitchen and preserve retries", async () => {
    const keys = ["inventory", "purchasing", "recipes"];
    const host = {
      routes: { href: (key) => "/" + key, invalidate: async () => {} },
      verifiedIdentity: async () => ({ provider: "github", subject: actor }),
      withInstallation: (_, work) =>
        work({
          config: {
            admin: {
              name: "Test",
              accent: "#ab0102",
              sidebar: "#142536",
              roles: ["owner"],
              features: keys,
              navigation: ["overview", ...keys].map((area) => ({
                area,
                label: area,
                href: "/" + area,
              })),
            },
          },
          services: {
            overview: {},
            inventory: { kitchen, stockName: "Stock" },
            purchasing: { kitchen, stockName: "Stock" },
            recipes: { kitchen, categories },
          },
          lookup: async () => ({ role: "owner", actorId: actor, active: true }),
        }),
    };
    async function attempt(command, values) {
      const input = new FormData();
      for (const [key, value] of Object.entries(values)) input.set(key, value);
      return submitModule(host, {}, command, input);
    }
    async function send(command, values) {
      const result = await attempt(command, values);
      assert.ok(result.ok, command);
      return result.id;
    }
    const flour = await send("ingredient", {
      intent: "create",
      name: "New flour",
      category: "Pantry",
      preferred_unit: "g",
    });
    const movement = {
      ingredient: flour,
      operation: randomUUID(),
      kind: "receive",
      quantity: "20",
      unit: "g",
      reason: "opening",
    };
    assert.equal((await attempt("movement", { ...movement, actor: "99" })).ok, false);
    await send("movement", { ...movement, kind: "count", operation: randomUUID(), quantity: "0" });
    await send("movement", movement);
    await send("movement", movement);
    await send("link", { ingredient_id: flour, supplier_id: supplier });
    const order = await send("order", {
      supplier_id: supplier,
      ingredient_id: flour,
      quantity_ordered: "2",
      order_unit: "g",
      unit_price: "1",
    });
    await send("transition", { id: order, target: "submitted" });
    const delivery = {
      order_id: order,
      receipt_id: randomUUID(),
      reference: "delivery",
      line_id: (await kitchen.purchaseOrderDetail(order)).items[0].id,
      quantity: "2",
      price: "1",
    };
    await send("receive", delivery);
    await send("receive", delivery);
    const onHand = async () =>
      Number(
        (await kitchen.inventoryDetails()).balances.find((r) => r.ingredient_id === flour).quantity,
      );
    assert.equal(await onHand(), 22);
    const screen = async () =>
      renderToStaticMarkup(await renderModule(host, {}, "purchasing", assert.fail, { id: order }));
    const revision = (html) => html.match(/name="event_id" value="(\d+)"/)?.[1];
    const received = await screen();
    assert.match(received, /delivery · Active/);
    assert.doesNotMatch(received, /Close remaining quantity|Confirm delivery/);
    const reverse = {
      order_id: order,
      event_id: revision(received),
      action: "reverse",
      receipt_id: delivery.receipt_id,
      reason: "Wrong invoice",
      confirm: "yes",
    };
    const foreign = { ...reverse, receipt_id: receipt.receipt };
    assert.equal((await attempt("adjust", foreign)).ok, false);
    await send("adjust", reverse);
    assert.equal((await attempt("adjust", reverse)).ok, false);
    assert.equal(await onHand(), 20);
    const corrected = await kitchen.purchaseOrderDetail(order);
    assert.equal(corrected.order.status, "submitted");
    assert.equal(Number(corrected.items[0].quantity_received), 0);
    assert.equal(corrected.receipts[0].reversed, true);
    assert.equal(corrected.events[0].actor_id, actor);
    assert.equal(corrected.events[0].reason, reverse.reason);
    const ledger = (await kitchen.inventoryDetails()).history[0];
    assert.equal(ledger.actor_id, actor);
    assert.equal(Number(ledger.quantity_delta), -2);
    assert.match(ledger.reason, /Wrong invoice/);
    const reopened = await screen();
    assert.match(reopened, /delivery · Reversed/);
    assert.match(reopened, /Wrong invoice/);
    assert.match(reopened, /Confirm delivery/);
    assert.doesNotMatch(reopened, /Reverse this delivery|Close remaining quantity/);

    const partial = { ...delivery, quantity: "0.5", reference: "A", receipt_id: randomUUID() };
    await send("receive", partial);
    const close = {
      order_id: order,
      event_id: revision(await screen()),
      action: "close",
      reason: "No more available",
      confirm: "yes",
    };
    await send("receive", { ...partial, reference: "B", receipt_id: randomUUID() });
    assert.equal((await attempt("adjust", close)).ok, false);
    const latest = await kitchen.purchaseOrderDetail(order);
    assert.equal(latest.order.status, "partially_received");
    assert.equal(await onHand(), 21);
    const current = { ...close, event_id: revision(await screen()) };
    await send("adjust", current);
    assert.equal((await attempt("adjust", current)).ok, false);
    const closed = await screen();
    assert.match(closed, /Remainder closed · No more available/);
    assert.match(closed, /This order stays closed/);
    assert.doesNotMatch(closed, /Close remaining quantity|Confirm delivery/);
    assert.equal(await onHand(), 21);
    await send("adjust", {
      ...reverse,
      receipt_id: partial.receipt_id,
      event_id: revision(closed),
    });
    assert.equal(await onHand(), 20.5);
    const final = await kitchen.purchaseOrderDetail(order);
    assert.equal(final.order.status, "closed");
    assert.equal(Number(final.items[0].quantity_received), 0.5);
    assert.deepEqual(
      final.receipts.filter((r) => !r.reversed).map((r) => r.reference),
      ["B"],
    );
    assert.deepEqual(
      final.events.slice(0, 2).map((e) => e.action),
      ["receipt_reversed", "remainder_closed"],
    );
    const report = await kitchen.purchasingReport();
    assert.deepEqual(
      report.receipts.filter((r) => r.purchase_order_id === order).map((r) => r.reference),
      ["B"],
    );
    const session_id = await send("start", { notes: "Synthetic count" });
    const container = { session_id, scan_id: randomUUID(), barcode: "12345678" };
    await send("scan", container);
    await send("scan", container);
    assert.equal((await kitchen.readCountSession(session_id)).scans.length, 1);
    await send("finish", { session_id, mode: "cancel" });
  });
});
