import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { resolvePrincipal, permits } from "../lib/access.ts";
import { configureAdmin } from "../lib/admin/index.ts";
import { AdminTheme, Dashboard, Metrics } from "../lib/ui/index.tsx";

const config = {
  name: "Bakery",
  accent: "#632a34",
  sidebar: "#254026",
  roles: ["owner", "employee"],
  features: ["recipes"],
  navigation: [
    { area: "overview", label: "Start", href: "/admin" },
    { area: "recipes", label: "Bakes", href: "/cards" },
    { area: "purchasing", label: "Orders", href: "/orders" },
  ],
};
test("provider namespaces stay distinct and revocation is immediate", async () => {
  let active = true;
  const lookup = async ({ provider, subject }) =>
    provider === "account" && subject === "123"
      ? { active, role: "owner", actorId: "internal" }
      : null;
  assert.deepEqual(await resolvePrincipal("account", "123", lookup), {
    actorId: "internal",
    role: "owner",
  });
  assert.equal(await resolvePrincipal("example", "123", lookup), null);
  assert.equal(
    (
      await resolvePrincipal("example", "123", async (id) => ({
        actorId: id.provider + "-" + id.subject,
        active: true,
        role: "manager",
      }))
    ).actorId,
    "example-123",
  );
  active = false;
  assert.equal(await resolvePrincipal("account", "123", lookup), null);
  for (const subject of ["123x", 123, undefined, "", "name@example.com"])
    assert.equal(await resolvePrincipal("account", subject, assert.fail), null);
  assert.equal(await resolvePrincipal("unknown", "123", assert.fail), null);
  assert.equal(
    await resolvePrincipal("account", "123", async () => ({
      actorId: "123",
      role: "superuser",
      active: true,
    })),
    null,
  );
  await assert.rejects(
    resolvePrincipal("account", "123", async () => {
      throw Error("offline");
    }),
    /offline/,
  );
});
test("roles and disabled areas constrain both navigation and operations", () => {
  const app = configureAdmin(config);
  assert.equal(permits("manager", "purchasing", "read"), true);
  assert.equal(permits("manager", "recipes", "write"), false);
  assert.equal(permits("employee", "inventory", "read"), false);
  assert.equal(permits("constructor", "overview", "read"), false);
  assert.equal(permits("owner", "missing", "read"), false);
  assert.equal(permits("owner", "recipes", "delete"), false);
  assert.deepEqual(app.navigation("manager"), []);
  assert.deepEqual(
    app.navigation("employee").map((x) => x.href),
    ["/admin", "/cards"],
  );
  assert.equal(app.allows("employee", "recipes", "write"), false);
  assert.equal(app.allows("owner", "recipes", "write"), true);
  for (const op of ["read", "write"]) assert.equal(app.allows("owner", "purchasing", op), false);
});
test("reject invalid configuration and external links", () => {
  for (const features of [["sales"], ["recipes", "recipes"]])
    assert.throws(() => configureAdmin({ ...config, features }));
  for (const href of ["//bad", "/\\bad", "javascript:alert(0)"])
    assert.throws(() =>
      configureAdmin({ ...config, navigation: [{ area: "overview", href, label: "Invalid" }] }),
    );
});
test("different brands and enabled modules render independently", () => {
  function render(options) {
    const theme = configureAdmin(options);
    return renderToStaticMarkup(
      h(
        AdminTheme,
        { theme },
        h(
          Dashboard,
          {
            brand: theme.name,
            active: "/admin",
            links: theme.navigation("owner"),
            title: "Overview",
            subtitle: "Owner",
            actions: "Sign out",
          },
          h(Metrics, { items: [{ label: "Products", value: 0 }] }),
        ),
      ),
    );
  }
  const bakery = render(config),
    truck = render({ ...config, name: "Truck", features: ["purchasing"], accent: "#842726" });
  assert.match(bakery, /Bakery/);
  assert.match(bakery, /Bakes/);
  assert.doesNotMatch(bakery, /Orders/);
  assert.match(truck, /Truck/);
  assert.match(truck, /Orders/);
  assert.doesNotMatch(truck, /Bakes/);
  assert.match(truck, /aria-current="page"/);
  assert.match(truck, /#842726/);
  assert.match(truck, /<dd>0<\/dd>/);
});
