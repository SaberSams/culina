import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as html } from "react-dom/server";
import { configureDashboard, withDashboard } from "@sabersams/culina-admin";
import { AdminTheme, Dashboard, DashboardState } from "@sabersams/culina-ui";
import { Field, FormSection, TableRegion } from "@sabersams/culina-ui/controls";

function fixture(role = "owner") {
  const config = {
    admin: {
      name: "North",
      accent: "#ffe182",
      sidebar: "#193951",
      roles: ["owner", "manager", "employee"],
      features: ["inventory", "recipes"],
      navigation: ["overview", "inventory", "recipes", "purchasing"].map((area) => ({
        area,
        label: area,
        href: "/" + area,
      })),
    },
    extensions: { costing: { label: "Costs", href: "/costing" } },
  };
  const scope = {
    config,
    services: { overview: {}, inventory: {}, recipes: {}, costing: {} },
    lookup: async () => ({ role, actorId: "42", active: true }),
    authorizeExtension: async (_principal, key, op) => key === "costing" && op === "read",
  };
  const host = {
    routes: { href: (key) => "/" + key, invalidate: async () => {} },
    verifiedIdentity: async () => ({ provider: "github", subject: "42" }),
    withInstallation: async (_, work) => work(scope),
  };
  return { host, scope, config };
}

test("dashboard rejects invalid registrations before dispatch", () => {
  for (const change of [
    ({ config }) => config.admin.roles.push("unknown"),
    ({ config }) => config.admin.roles.push("owner"),
    ({ config }) => config.admin.navigation.shift(),
    ({ config }) => config.admin.features.push("catalog"),
    ({ config }) => (config.extensions.test = {}),
    ({ config }) => (config.extensions.costing.label = " "),
    ({ config }) => (config.extensions.costing.href = "/inventory"),
    ({ config }) => (config.admin.extra = true),
    ({ config }) => (config.admin.accent = ["#aaaaaa"]),
    ({ scope }) => delete scope.services.costing,
    ({ host }) => (host.routes.href = () => "/wrong"),
    ...["//other", "/../costing", "/%2fcosting", "/x\\y", "/a?b", "/a#b"].map(
      (href) =>
        ({ config, host }) => {
          config.extensions.costing.href = href;
          host.routes.href = (key) => (key === "costing" ? href : "/" + key);
        },
    ),
  ]) {
    const f = fixture();
    change(f);
    assert.throws(() => configureDashboard(f.config, f.host.routes, f.scope.services));
  }
});

test("navigation and direct access share role, registration and extension decisions", async () => {
  for (const [role, expected] of [
    ["employee", ["overview", "recipes"]],
    ["manager", ["overview", "inventory", "recipes"]],
    ["owner", ["overview", "inventory", "recipes", "costing"]],
  ]) {
    const { host, scope } = fixture(role);
    if (role !== "owner") scope.authorizeExtension = assert.fail;
    for (const module of [
      "overview",
      "recipes",
      "inventory",
      "costing",
      "purchasing",
      "production",
      "catalog",
      "unknown",
    ]) {
      const allowed = expected.includes(module);
      const result = await withDashboard(
        host,
        {},
        module,
        "read",
        allowed
          ? async ({ links, service, active }) => {
              assert.equal(active, "/" + module);
              assert.equal(service, scope.services[module]);
              return links.map((l) => l.module);
            }
          : assert.fail,
      );
      assert.deepEqual(result, allowed ? expected : null);
    }
    assert.equal(await withDashboard(host, {}, "costing", "write", assert.fail), null);
    assert.equal(
      await withDashboard(
        host,
        {},
        "inventory",
        "write",
        role === "owner" ? async () => true : assert.fail,
      ),
      role === "owner" ? true : null,
    );
  }
});

test("fresh principal and operation checks fail closed", async () => {
  const { host, scope, config } = fixture();
  const read = () => withDashboard(host, {}, "costing", "read", assert.fail);
  scope.authorizeExtension = async () => "yes";
  assert.equal(await read(), null);
  scope.authorizeExtension = async () => true;
  config.admin.roles = ["employee"];
  assert.equal(await read(), null);
  config.admin.roles = ["owner"];
  host.verifiedIdentity = async () => ({ provider: "google", subject: "42" });
  assert.equal(await withDashboard(host, {}, "recipes", "write", assert.fail), null);
  scope.lookup = async () => ({ active: false, actorId: "42", role: "owner" });
  assert.equal(await read(), null);
  scope.lookup = async () => {
    throw Error("offline");
  };
  await assert.rejects(read(), /offline/);
  host.verifiedIdentity = async () => null;
  assert.equal(await read(), null);
});

test("shell has a skip target, contrasting text, named groups and status feedback", async () => {
  const { host } = fixture("employee");
  const markup = await withDashboard(
    host,
    {},
    "recipes",
    "read",
    async ({ theme, brand, active, links }) =>
      html(
        h(
          AdminTheme,
          { theme },
          h(
            Dashboard,
            { brand, active, links, title: "Recipes", subtitle: "Library" },
            h(
              FormSection,
              { legend: "Filter" },
              h("label", null, "Name", h(Field, { name: "name" })),
            ),
            h(TableRegion, { caption: "Results" }),
            h(DashboardState, { kind: "empty", action: "Add" }, "No results"),
          ),
        ),
      ),
  );
  assert.match(markup, /href="#([^"]+)">Skip to content[\s\S]+id="\1" tabindex="-1"/i);
  for (const part of [
    "--admin-sidebar-text:#fff",
    "--admin-accent-text:#000",
    'aria-current="page"',
    "<legend>Filter",
    "<caption>Results",
    'role="status"',
    'aria-label="Results"',
  ])
    assert.ok(markup.includes(part), part);
  assert.doesNotMatch(markup, /costing|inventory/);
  assert.match(html(h(DashboardState, { kind: "error" }, "Unavailable")), /role="alert"/);
  assert.doesNotMatch(
    html(h(DashboardState, { kind: "loading", action: "Retry" }, "Loading")),
    /Retry/,
  );
});
