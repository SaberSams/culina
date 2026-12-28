import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createNextDashboardHost } from "@sabersams/culina-dashboard/server";

const origin = "https://kitchen.example.invalid";
const change = { intent: "create", body: { name: "Example" } };

function make(name, basePath) {
  const state = {
    session: true,
    active: true,
    role: "owner",
    origin,
    writes: 0,
    paths: [],
    photoReads: 0,
  };
  const services = {
    overview: { metrics: async () => [{ label: name, value: 1 }] },
    recipes: {
      categories: ["Meals"],
      kitchen: {
        listCards: async () => [
          {
            id: "shared",
            archived: false,
            has_photo: true,
            reference: "M-00",
            body: { name, yield: "1 piece", lines: [], steps: [] },
          },
        ],
        listIngredients: async () => [],
        readPhoto: async () => {
          state.photoReads++;
          return Uint8Array.of(255, 216, 255, 217);
        },
        saveCard: async (_change, actor) => {
          assert.equal(actor, "42");
          state.writes++;
          return { id: "shared", body: { name, steps: [], lines: [] } };
        },
      },
    },
  };
  const options = {
    settings: {
      name,
      basePath,
      enabledModules: ["overview", "recipes"],
      roles: ["owner", "employee"],
    },
    services,
    lookup: async () => ({ actorId: "42", role: state.role, active: state.active }),
    authorizeExtension: async () => false,
    verifySession: async () => (state.session ? { provider: "github", subject: "42" } : null),
    requestOrigin: async () => state.origin,
    origin,
    revalidatePath: async (path) => state.paths.push(path),
    publicPaths: ["/menu"],
  };
  return { adapter: createNextDashboardHost(options), state, options };
}

test("App Router adapter validates routes, scopes each operation and refuses forged origins and revoked actors", async () => {
  const a = make("Kitchen A", "/a");
  const b = make("Kitchen B", "/b");
  const [first, second] = await Promise.all([
    a.adapter.page("overview", {}, a.adapter.action),
    b.adapter.page("overview", {}, b.adapter.action),
  ]);
  assert.match(renderToStaticMarkup(first), /Kitchen A/);
  assert.doesNotMatch(renderToStaticMarkup(first), /Kitchen B/);
  assert.match(renderToStaticMarkup(second), /Kitchen B/);
  for (const [module, query] of [
    ["inventory", {}],
    ["constructor", {}],
    ["recipes", { id: ["shared", "shared"] }],
    ["recipes", { role: "owner" }],
  ]) {
    assert.equal(await a.adapter.page(module, query, a.adapter.action), null);
  }
  assert.equal((await a.adapter.action("movement", new FormData())).ok, false);
  for (const bad of [null, "https://evil.invalid", origin + "/", "null"]) {
    a.state.origin = bad;
    assert.equal((await a.adapter.action("recipe", change)).ok, false);
  }
  a.state.origin = origin;
  assert.equal(
    (await a.adapter.action("recipe", { ...change, actor: "9", installation: "B" })).ok,
    false,
  );
  assert.equal(a.state.writes, 0);
  assert.equal((await a.adapter.action("recipe", change)).ok, true);
  assert.equal(a.state.writes, 1);
  assert.equal(b.state.writes, 0);
  assert.deepEqual(a.state.paths, ["/a/recipes", "/a/overview", "/menu"]);
  assert.deepEqual(b.state.paths, []);
  a.state.role = "employee";
  assert.equal((await a.adapter.action("recipe", change)).ok, false);
  assert.ok(await a.adapter.page("recipes", {}, a.adapter.action));
  const good = await a.adapter.photo(["shared"]);
  assert.equal(good.status, 200);
  assert.equal(good.headers.get("content-type"), "image/jpeg");
  assert.match(good.headers.get("cache-control"), /no-store/);
  a.state.active = false;
  assert.equal(await a.adapter.page("overview", {}, a.adapter.action), null);
  assert.equal((await a.adapter.action("recipe", change)).ok, false);
  assert.equal((await a.adapter.photo(["shared"])).status, 404);
  a.state.active = true;
  a.state.session = false;
  assert.equal((await a.adapter.photo(["shared"])).status, 404);
  assert.equal((await a.adapter.action("recipe", change)).ok, false);
  assert.equal((await b.adapter.photo(["shared", "shared"])).status, 404);
  assert.equal(a.state.writes, 1);
  assert.equal(a.state.photoReads, 1);
});

test("startup rejects unsafe origin or paths and unavailable provider fails closed", async () => {
  const { options } = make("Test Kitchen", "/admin");
  for (const extra of [
    { origin: "http://example.invalid" },
    { origin: origin + "/path" },
    { publicPaths: ["//bad.invalid"] },
    { verifySession: null },
  ]) {
    assert.throws(() => createNextDashboardHost({ ...options, ...extra }));
  }
  const broken = createNextDashboardHost({
    ...options,
    verifySession: async () => {
      throw Error("secret provider error");
    },
  });
  await assert.rejects(
    broken.page("overview", {}, broken.action),
    /^Error: Dashboard temporarily unavailable$/,
  );
  assert.equal((await broken.action("recipe", change)).ok, false);
  const photo = await broken.photo(["shared"]);
  assert.equal(photo.status, 503);
  assert.match(photo.headers.get("cache-control"), /no-store/);
  assert.equal(await photo.text(), "");
});
