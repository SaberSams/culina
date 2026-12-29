import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { directHost, operator, poolHost, registeredCallback } from "./fixtures/providers.mjs";

const build = ["starter/scripts/vercel-build.ts"];
const config = [
  "--input-type=module",
  "-e",
  'import { databaseUrl } from "./starter/lib/config.ts"; databaseUrl("DATABASE_URL")',
];
const demo = [
  "--input-type=module",
  "-e",
  'import "./apps/demo/vercel-build.mjs"; import settings from "./apps/demo/next.config.mjs"; console.log(settings.pageExtensions.join(","))',
];
const production = {
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_PROJECT_PRODUCTION_URL: "shop.example",
  VERCEL_URL: "alias.example",
};
const preview = { ...production, VERCEL_ENV: "preview" };
const runtime = {
  ...production,
  DATABASE_URL: operator.DATABASE_URL,
  CULINA_INSTALLATION_ID: operator.CULINA_INSTALLATION_ID,
  GITHUB_CLIENT_ID: "fixture",
  GITHUB_CLIENT_SECRET: "fixture-private-client",
  SESSION_KEY: "ab".repeat(32),
};

function check(args, env, expected) {
  const child = spawnSync(process.execPath, ["--experimental-strip-types", ...args], {
    env,
    encoding: "utf8",
    timeout: 15000,
  });
  assert.ifError(child.error);
  const output = child.stdout + child.stderr;
  assert.doesNotMatch(output, /fixture-private|postgresql:\/\//);
  assert.ok(
    !output.includes(runtime.SESSION_KEY) && !output.includes(operator.CULINA_INSTALLATION_ID),
  );
  assert.equal(child.status, expected, output);
  return child.stdout.trim();
}

const review = ["starter/scripts/check-providers.ts", directHost, registeredCallback];

test("manual bootstrap works without provider automation, API keys or a live database", () => {
  assert.match(check(review, operator, 0), /Local settings match/);
  check(
    review,
    { ...operator, DATABASE_URL: operator.DATABASE_URL.replace(poolHost, directHost) },
    0,
  );
  check(build, runtime, 0);
  check(config, runtime, 0);
  check(review, { ...operator, ...production }, 1);
  check(review.slice(0, 2), operator, 1);
  for (const callback of [
    "https://alias.example/auth/callback",
    registeredCallback + "/",
    registeredCallback + "?next=/admin",
    "http://shop.example/auth/callback",
  ])
    check([review[0], directHost, callback], operator, 1);
});

test("operator rejects branch collisions, pooled migration, shared roles and unchecked TLS", () => {
  const other = directHost.replace("ep-synthetic", "ep-vercel-dev");
  const direct = operator.MIGRATION_DATABASE_URL;
  for (const value of [
    direct.replace(directHost, other),
    direct.replace(directHost, poolHost),
    direct.replace("operator:", "r%75ntime:"),
    direct.replace(directHost, directHost + ":6432"),
    direct.replace("/shop", "/elsewhere"),
    direct.replace("verify-full", "require"),
    direct + "&sslmode=disable",
    "invalid-fixture-private",
  ])
    check(review, { ...operator, MIGRATION_DATABASE_URL: value }, 1);
  // Even a matching pair copied from another branch must match the independently reviewed host.
  check([review[0], other, registeredCallback], operator, 1);
  check([review[0], poolHost, registeredCallback], operator, 1);
  check(review, { ...operator, DATABASE_URL: operator.DATABASE_URL.replace(poolHost, other) }, 1);
  check(review, { ...operator, CULINA_INSTALLATION_ID: "" }, 1);
});

test("hosted build and request handling reject the same unsafe connection options", () => {
  for (const url of [
    runtime.DATABASE_URL.replace("verify-full", "require"),
    runtime.DATABASE_URL + "&sslmode=disable",
    runtime.DATABASE_URL + "&ssl=0",
    runtime.DATABASE_URL + "&host=other.example",
    runtime.DATABASE_URL + "&user=operator",
    "invalid-fixture-private",
  ]) {
    const env = { ...runtime, DATABASE_URL: url };
    check(build, env, 1);
    check(config, env, 1);
  }
});

test("only a credential-free sandbox can build in Preview, including with a production domain", () => {
  const { buildCommand } = JSON.parse(readFileSync("apps/demo/vercel.json", "utf8"));
  assert.match(buildCommand, /^node vercel-build\.mjs && /);
  check(build, preview, 1);
  check(config, { ...runtime, ...preview }, 1);
  for (const env of [{}, preview, { ...production, VERCEL_TARGET_ENV: "staging" }]) {
    assert.equal(check(demo, env, 0), "demo.tsx,demo.ts");
    check(demo, { ...env, DATABASE_URL: runtime.DATABASE_URL }, 1);
    check(demo, { ...env, CULINA_DEMO_CONNECTED: "1" }, 1);
  }
  for (const key of [
    "DATABASE_URL",
    "GITHUB_CLIENT_ID",
    "GITHUB_CLIENT_SECRET",
    "SESSION_KEY",
    "CULINA_INSTALLATION_ID",
    "MIGRATION_DATABASE_URL",
    "OWNER_GITHUB_ID",
    "ALLOW_SYNTHETIC_SEED",
  ])
    check(demo, { ...preview, [key]: "fixture-private" }, 1);
  assert.match(check(demo, { ...runtime, CULINA_DEMO_CONNECTED: "1" }, 0), /connected\.tsx/);
});

test("partial integration cleanup must also clear prefixed and legacy credentials", () => {
  const aliases = [
    "DATABASE_URL_UNPOOLED",
    "FOOD_PGPASSWORD",
    "POSTGRES_URL_NON_POOLING",
    "FOOD_POSTGRES_PRISMA_URL",
    "NEXT_PUBLIC_DATABASE_URL",
    "NEXT_PUBLIC_SESSION_KEY",
  ];
  for (const key of aliases) {
    const extra = { [key]: "fixture-private" };
    check(build, { ...runtime, ...extra }, 1);
    check(demo, { ...preview, ...extra }, 1);
  }
  // Removing the test integration leaves only the reviewed Production settings.
  check(build, runtime, 0);
  assert.equal(check(demo, preview, 0), "demo.tsx,demo.ts");
});
