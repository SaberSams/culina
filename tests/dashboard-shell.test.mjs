import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as html } from "react-dom/server";
import {
  DashboardShell,
  DashboardPanel,
  DashboardPageState,
  DashboardOverview,
} from "@sabersams/culina-dashboard";
import {
  renderDashboardModule,
  renderDashboardOverview,
  renderDashboardPage,
  submitModule,
} from "@sabersams/culina-dashboard/server";
import { shellProfile } from "./fixtures/dashboard-shell.mjs";

test("overview groups read only the navigation authorized for each profile", async () => {
  for (const [profile, expected] of [
    [
      "fern",
      ["overview", "inventory", "recipes", "purchasing", "costing", "production", "catalog"],
    ],
    ["juniper", ["overview", "recipes"]],
  ]) {
    const { host, calls, name } = shellProfile(profile);
    const markup = html(await renderDashboardOverview(host, "synthetic"));
    assert.deepEqual(calls, expected);
    assert.match(markup, /class="culina-shell"/);
    assert.match(markup, /<h1>Overview<\/h1>/);
    assert.match(markup, /<h2[^>]*>Summary<\/h2>/);
    assert.match(markup, /<h2[^>]*>Management modules<\/h2>/);
    assert.ok(markup.includes(name));
    const nav = markup.split("</nav>")[0];
    for (const key of expected) assert.ok(nav.includes('href="/' + profile + "/" + key + '"'));
    assert.equal(nav.match(/aria-current="page"/g)?.length, 1);
    if (profile === "juniper") assert.doesNotMatch(markup, /inventory|purchasing|costing|catalog/i);
  }
});

test("host page callbacks run only after fresh authorization and receive scoped services", async () => {
  const { host, scope } = shellProfile("fern");
  let seen = 0;
  const markup = html(
    await renderDashboardPage(host, "synthetic", "recipes", async (context) => {
      seen++;
      assert.equal(context.module, "recipes");
      assert.equal(context.service, scope.services.recipes);
      assert.equal(context.canWrite, true);
      return {
        subtitle: "Recipe library",
        actions: h("a", { href: "/fern/overview" }, "Back to overview"),
        content: h(DashboardPanel, { title: "Cards" }, h("p", null, "Host content")),
      };
    }),
  );
  assert.match(markup, /<h1>Recipes<\/h1>/);
  assert.match(markup, /href="\/fern\/recipes" aria-current="page"/);
  assert.match(markup, /Recipe library/);
  assert.match(markup, /Back to overview/);
  assert.match(markup, /Host content/);
  assert.equal(seen, 1);
  assert.equal(await renderDashboardPage(host, "invalid", "recipes", assert.fail), null);
  scope.lookup = async () => null;
  assert.equal(await renderDashboardPage(host, "synthetic", "recipes", assert.fail), null);
  const reduced = shellProfile("juniper");
  assert.equal(
    await renderDashboardPage(reduced.host, "synthetic", "inventory", assert.fail),
    null,
  );
  assert.equal(await renderDashboardPage(reduced.host, "synthetic", "catalog", assert.fail), null);
  const readOnly = html(
    await renderDashboardPage(reduced.host, "synthetic", "recipes", async ({ canWrite }) => {
      assert.equal(canWrite, false);
      return { content: "Read-only page" };
    }),
  );
  assert.match(readOnly, /Read only/);
});

test("host page failures and missing resources use safe shell states; lookup failure propagates", async () => {
  const { host, scope } = shellProfile("fern");
  const failed = html(
    await renderDashboardPage(host, "synthetic", "recipes", async () => {
      throw Error("Private DB details");
    }),
  );
  assert.match(failed, /data-page-state="error"/);
  assert.match(failed, /role="alert"/);
  assert.doesNotMatch(failed, /Private DB details/);
  const missing = html(await renderDashboardPage(host, "synthetic", "recipes", async () => null));
  assert.match(missing, /data-page-state="not-found"/);
  assert.match(missing, /role="status"/);
  assert.match(missing, /<h1>Recipes<\/h1>/);
  scope.lookup = async () => {
    throw Error("Lookup failed");
  };
  await assert.rejects(
    renderDashboardPage(host, "synthetic", "recipes", assert.fail),
    /Lookup failed/,
  );
});

test("shell exposes landmarks, skip target, accessible status and non-inert recovery slots", () => {
  const shell = html(
    h(
      DashboardShell,
      {
        brand: "Sample",
        theme: { accent: "#ffdd99", sidebar: "#ffffff" },
        title: "Overview",
        subtitle: "Read only",
        active: "/manage",
        links: [{ href: "/manage", label: "Overview" }],
      },
      h(DashboardOverview, { metrics: [], modules: [] }),
    ),
  );
  assert.equal(shell.match(/<main\b/g)?.length, 1);
  assert.equal(shell.match(/<h1\b/g)?.length, 1);
  const skip = shell.match(/class="culina-skip" href="#([^"]+)"/);
  assert.ok(skip && shell.includes('id="' + skip[1] + '" tabindex="-1"'));
  assert.ok(
    shell.includes('</nav><main class="admin-content" id="' + skip[1] + '" tabindex="-1">'),
  );
  assert.match(shell, /<nav aria-label="Business management"/);
  assert.match(shell, /aria-current="page"/);
  assert.match(shell, /data-page-state="empty"/);
  assert.doesNotMatch(shell, /Management modules/);
  for (const status of ["loading", "empty", "error", "not-found"]) {
    const rendered = html(
      h(DashboardPageState, { status, action: h("a", { href: "/retry" }, "Retry") }),
    );
    assert.ok(rendered.includes('data-page-state="' + status + '"'));
    assert.match(rendered, status === "error" ? /role="alert"/ : /role="status"/);
    assert.equal(rendered.includes("Retry"), status !== "loading");
  }
});

test("operational shell uses one fresh guard, respects role, and handles read failures safely", async () => {
  const { host, scope } = shellProfile("juniper");
  let reads = 0,
    identities = 0;
  const identity = host.verifiedIdentity;
  host.verifiedIdentity = async (request) => {
    identities++;
    return identity(request);
  };
  scope.services.recipes = {
    kitchen: {
      listCards: async () => {
        reads++;
        return [
          {
            id: "one",
            reference: "R-00",
            archived: false,
            body: {
              name: "Synthetic snack",
              yield: "2 pieces",
              lines: [],
              steps: ["Mix."],
            },
          },
          { id: "two", archived: true, body: { name: "Archived private card" } },
        ];
      },
    },
    categories: ["Example"],
  };
  const dispatch = async () => assert.fail("Reads must not dispatch commands");
  const markup = html(await renderDashboardModule(host, "synthetic", "recipes", dispatch));
  assert.match(markup, /class="culina-shell"/);
  assert.match(markup, /Read only/);
  assert.match(markup, /Synthetic snack/);
  assert.doesNotMatch(markup, /Archived private card|Save recipe/);
  assert.equal(identities, 1);
  assert.equal(reads, 1);
  assert.equal(await renderDashboardModule(host, "invalid", "recipes", dispatch), null);
  assert.equal(await renderDashboardModule(host, "synthetic", "inventory", dispatch), null);
  assert.equal(await renderDashboardModule(host, "synthetic", "catalog", dispatch), null);
  assert.equal((await submitModule(host, "synthetic", "recipe", {})).ok, false);
  assert.equal(reads, 1);
  scope.services.recipes.kitchen.listCards = async () => {
    throw Error("Private database failure");
  };
  const failed = html(await renderDashboardModule(host, "synthetic", "recipes", dispatch));
  assert.match(failed, /class="culina-shell"/);
  assert.match(failed, /role="alert"/);
  assert.doesNotMatch(failed, /Private database failure/);
  scope.lookup = async () => {
    throw Error("Lookup failed");
  };
  await assert.rejects(
    renderDashboardModule(host, "synthetic", "recipes", dispatch),
    /Lookup failed/,
  );
});
