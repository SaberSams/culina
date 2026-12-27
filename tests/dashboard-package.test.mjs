import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Dashboard, AdminTheme } from "@sabersams/culina-dashboard";
import {
  configureModules,
  renderModule,
  submitModule,
  recipePhoto,
} from "@sabersams/culina-dashboard/server";
import * as ui from "@sabersams/culina-ui";
import * as modules from "@sabersams/culina-ui/modules";

test("dashboard facade reuses public UI and server composition without a second policy", () => {
  assert.equal(Dashboard, ui.Dashboard);
  assert.equal(AdminTheme, ui.AdminTheme);
  assert.equal(configureModules, modules.configureModules);
  assert.equal(renderModule, modules.renderModule);
  assert.equal(submitModule, modules.submitModule);
  assert.equal(recipePhoto, modules.recipePhoto);
});

function fixture(name, subject) {
  const routes = {
    href: (key) => "/manage/" + key,
    invalidate: async () => assert.fail("Denied commands must not invalidate views"),
  };
  const config = {
    admin: {
      name,
      accent: "#337755",
      sidebar: "#112233",
      roles: ["owner"],
      features: [],
      navigation: [{ area: "overview", label: "Overview", href: routes.href("overview") }],
    },
  };
  const services = {
    overview: { metrics: async () => [{ label: name + " inventory", value: 1 }] },
  };
  const scope = {
    config,
    services,
    lookup: async (id) =>
      id.subject === subject ? { role: "owner", actorId: subject, active: true } : null,
    authorizeExtension: async () => false,
  };
  const host = {
    routes,
    verifiedIdentity: async (request) =>
      request === "valid" ? { provider: "github", subject } : null,
    withInstallation: async (_request, run) => run(scope),
  };
  return { host, scope };
}

test("scoped overview works independently and denied requests do not render or mutate", async () => {
  const first = fixture("Fictional Orchard", "42");
  const second = fixture("Fictional Mill", "43");
  const dispatch = async () => assert.fail("Render must not dispatch");
  for (const { host, scope } of [first, second]) {
    configureModules(scope.config, host.routes, scope.services);
    const markup = renderToStaticMarkup(await renderModule(host, "valid", "overview", dispatch));
    assert.ok(markup.includes(scope.config.admin.name + " inventory"));
    const other = host === first.host ? second : first;
    assert.ok(!markup.includes(other.scope.config.admin.name));
    assert.equal(await renderModule(host, "invalid", "overview", dispatch), null);
    assert.equal(await renderModule(host, "valid", "recipes", dispatch), null);
    assert.equal((await submitModule(host, "valid", "movement", new FormData())).ok, false);
    assert.equal((await submitModule(host, "invalid", "movement", new FormData())).ok, false);
    scope.lookup = async () => null;
    assert.equal(await renderModule(host, "valid", "overview", dispatch), null);
  }
});
