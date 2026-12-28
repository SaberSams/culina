import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup as html } from "react-dom/server";
import {
  configureBusinessDashboard,
  renderDashboardModule,
  renderDashboardOverview,
  submitModule,
} from "@sabersams/culina-dashboard/server";

const minimum = { name: "Example Kitchen", enabledModules: ["overview"] };
const noMutation = async () => assert.fail("Mutation or invalidation not expected");
const overview = { metrics: async () => [{ label: "Stock", value: 1234.5 }] };

test("configuration supplies immutable defaults and derives routes and policy without service calls", async () => {
  const calls = [];
  const input = {
    ...minimum,
    theme: { accent: "#aabbcc" },
    roles: ["owner"],
    labels: { overview: "Summary" },
  };
  const result = configureBusinessDashboard(
    input,
    { overview: { metrics: noMutation } },
    async (...args) => calls.push(args),
  );
  assert.deepEqual(result.modules, ["overview"]);
  assert.equal(result.routes.href("overview"), "/admin/overview");
  assert.deepEqual(result.config.presentation, {
    locale: "en-US",
    timeZone: "America/Los_Angeles",
    preferredUnits: "metric",
    print: { cardSize: "3x5" },
  });
  assert.equal(result.config.admin.navigation[0].label, "Summary");
  assert.equal(result.config.admin.accent, "#aabbcc");
  input.roles.push("employee");
  input.theme.accent = "#ffffff";
  input.labels.overview = "Changed";
  assert.deepEqual(result.config.admin.roles, ["owner"]);
  assert.equal(result.config.admin.accent, "#aabbcc");
  assert.equal(result.config.admin.navigation[0].label, "Summary");
  assert.ok(Object.isFrozen(result.config.presentation.print));
  assert.ok(Object.isFrozen(result.config.admin.navigation[0]));
  assert.throws(() => result.routes.href("constructor"), /Unknown/);
  await result.routes.invalidate(["inventory", "overview", "catalog"], true);
  assert.deepEqual(calls, [[["overview"], true]]);
});

test("configuration rejects contradictory, unsupported, unsafe or secret-shaped values", () => {
  const cases = [
    { name: " " },
    { name: 4 },
    { enabledModules: [] },
    { enabledModules: ["overview", "overview"] },
    { enabledModules: ["overview", "employee-scheduling"] },
    { enabledModules: ["overview", "constructor"] },
    { roles: [] },
    { roles: ["owner", "owner"] },
    { roles: ["admin"] },
    { roles: ["employee"], enabledModules: ["overview", "inventory"] },
    { roles: ["manager"], enabledModules: ["overview", "catalog"] },
    { labels: { inventory: "Disabled label" } },
    { basePath: "https://example.invalid" },
    { basePath: "//external" },
    { basePath: "/foo/../admin" },
    { basePath: "/foo/%2e%2e" },
    { basePath: "/admin/" },
    { theme: { accent: "red" } },
    { theme: { sidebar: "#ffffff;display:none" } },
    { logo: "https://example.invalid/brand.png" },
    { logo: "//external/logo.png" },
    { logo: "/assets/../logo.png" },
    { logo: "/logo.svg?secret=sentinel" },
    { locale: "not_a_locale" },
    { locale: "zz-ZZ" },
    { timeZone: "Mars/Olympus" },
    { timeZone: "+01:00" },
    { preferredUnits: "gallons" },
    { print: { cardSize: "A4" } },
    { print: null },
    { databaseUrl: "sentinel" },
    { theme: { token: "sentinel" } },
    { print: { secret: "sentinel" } },
    { enabledModules: ["overview", "recipes"] },
  ];
  for (const extra of cases) {
    assert.throws(
      () => configureBusinessDashboard({ ...minimum, ...extra }, { overview }, noMutation),
      (error) => error instanceof Error && !error.message.includes("sentinel"),
      JSON.stringify(extra),
    );
  }
  assert.throws(() => configureBusinessDashboard(null, { overview }, noMutation));
  assert.throws(() => configureBusinessDashboard(minimum, { overview }, null));
});

function installation({ name, basePath, logo, locale, role = "owner", roles = ["owner"] }) {
  let saves = 0;
  const invalidations = [];
  const services = {
    overview: { metrics: async () => [{ label: name + " quantity", value: 1234.5 }] },
    // These deliberately share a resource key and provider subject across separate scopes.
    recipes: {
      categories: ["Meals"],
      kitchen: {
        listCards: async () => [
          {
            id: "same-card",
            archived: false,
            reference: "M-00",
            body: { name: name + " private recipe", yield: "1 piece", lines: [], steps: [] },
          },
        ],
        listIngredients: async () => [],
        readPhoto: noMutation,
        saveCard: async () => {
          saves++;
          return { id: "same-card", body: { name, steps: [], lines: [] } };
        },
      },
    },
    inventory: { kitchen: { recordMovement: noMutation }, stockName: "Disabled stock" },
  };
  const { config, routes } = configureBusinessDashboard(
    { name, enabledModules: ["overview", "recipes"], basePath, logo, locale, roles },
    services,
    async (...args) => invalidations.push(args),
  );
  const host = {
    routes,
    verifiedIdentity: async (request) =>
      request.session === name ? { provider: "github", subject: "42" } : null,
    withInstallation: async (_request, work) =>
      work({
        config,
        services,
        lookup: async () => ({ actorId: "42", role, active: true }),
        authorizeExtension: noMutation,
      }),
  };
  return { host, config, invalidations, saves: () => saves };
}

test("two concurrently rendered installations remain isolated; flags, roles and paths do not grant write access", async () => {
  const a = installation({ name: "Fictional A", basePath: "/a", logo: "/a.svg", locale: "en-US" });
  const b = installation({
    name: "Fictional B",
    basePath: "/b",
    logo: "/b.svg",
    locale: "de-DE",
    role: "employee",
    roles: ["employee"],
  });
  const spoofed = {
    session: "Fictional A",
    tenant: "Fictional B",
    role: "owner",
    enabledModules: ["inventory"],
  };
  const bRequest = { ...spoofed, session: "Fictional B" };
  const [first, second] = await Promise.all([
    renderDashboardOverview(a.host, spoofed).then(html),
    renderDashboardOverview(b.host, bRequest).then(html),
  ]);
  assert.match(first, /Fictional A quantity/);
  assert.match(first, /1,234\.5/);
  assert.match(first, /href="\/a\/recipes"/);
  assert.match(first, /src="\/a.svg"/);
  assert.doesNotMatch(first, /Fictional B|\/b\/recipes|enabledModules|Disabled stock/);
  assert.match(second, /Fictional B quantity/);
  assert.match(second, /1\.234,5/);
  assert.match(second, /href="\/b\/recipes"/);
  assert.match(second, /src="\/b.svg"/);
  assert.doesNotMatch(second, /Fictional A|\/a\/recipes|enabledModules|Disabled stock/);
  const detail = html(await renderDashboardModule(b.host, bRequest, "recipes", noMutation));
  assert.match(detail, /Fictional B private recipe/);
  assert.match(detail, /Read only/);
  assert.equal(await renderDashboardModule(a.host, bRequest, "recipes", noMutation), null);
  assert.equal(await renderDashboardModule(a.host, spoofed, "inventory", noMutation), null);
  assert.equal((await submitModule(a.host, spoofed, "movement", new FormData())).ok, false);
  assert.equal(
    (
      await submitModule(b.host, bRequest, "recipe", {
        intent: "create",
        body: { name: "Example" },
      })
    ).ok,
    false,
  );
  assert.equal(
    (await submitModule(a.host, spoofed, "recipe", { intent: "create", body: { name: "Example" } }))
      .ok,
    true,
  );
  assert.equal(a.saves(), 1);
  assert.equal(b.saves(), 0);
  assert.deepEqual(a.invalidations, [[["recipes", "overview"], true]]);
  assert.deepEqual(b.invalidations, []);
});
