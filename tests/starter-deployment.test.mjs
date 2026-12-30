import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const production = {
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_PROJECT_PRODUCTION_URL: "shop.example",
  VERCEL_URL: "untrusted-alias.example",
};
const secrets = {
  GITHUB_CLIENT_ID: "fixture",
  GITHUB_CLIENT_SECRET: randomBytes(16).toString("hex"),
  SESSION_KEY: randomBytes(32).toString("hex"),
  DATABASE_URL: "postgresql://runtime:fixture@localhost/shop",
};

// Isolate each deployment from the caller's environment, including local operator credentials.
function run(env, args, ok) {
  const result = spawnSync(process.execPath, ["--experimental-strip-types", ...args], {
    env,
    encoding: "utf8",
  });
  assert.ifError(result.error);
  assert.equal(result.status, ok ? 0 : 1, result.stderr);
  for (const secret of [secrets.GITHUB_CLIENT_SECRET, secrets.SESSION_KEY, secrets.DATABASE_URL])
    assert.ok(!(result.stdout + result.stderr).includes(secret));
  return result.stdout.trim();
}

function config(env, expression, ok = true) {
  return run(
    { ...secrets, ...env },
    [
      "--input-type=module",
      "-e",
      `import { authConfig, databaseUrl } from "./starter/lib/config.ts"; console.log(${expression})`,
    ],
    ok,
  );
}

test("standalone build validates production metadata without secrets or a database", () => {
  const build = ["starter/scripts/vercel-build.ts"];
  run(production, build, true);
  run({}, build, false);
  run({ ...production, VERCEL_ENV: "preview" }, build, false);
  run({ ...production, VERCEL_PROJECT_PRODUCTION_URL: "" }, build, false);
  run({ ...production, CULINA_DEV_ACCENT: "#123456" }, build, false);
  run({ ...production, BUSINESS_TIME_ZONE: "+02:00" }, build, false);
  run({ ...production, BUSINESS_CURRENCY: "EUR" }, build, false);
});

test("production preflight runs before the shared workspaces are compiled", () => {
  const root = mkdtempSync(join(tmpdir(), "culina-preflight-"));
  try {
    for (const path of ["lib", "scripts", "package.json"])
      cpSync(join("starter", path), join(root, path), { recursive: true });
    run(production, [join(root, "scripts", "vercel-build.ts")], true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("OAuth uses the production domain or a trusted override, never a deployment alias", () => {
  const callback = "authConfig().callback";
  assert.equal(config(production, callback), "https://shop.example/auth/callback");
  assert.equal(
    config({ ...production, APP_ORIGIN: "https://custom.example" }, callback),
    "https://custom.example/auth/callback",
  );
  assert.equal(
    config({ APP_ORIGIN: "http://localhost:3000" }, callback),
    "http://localhost:3000/auth/callback",
  );
  for (const domain of ["shop.example/path", "user@shop.example", "shop.example?alias", ""])
    config({ ...production, VERCEL_PROJECT_PRODUCTION_URL: domain }, callback, false);
  config({ ...production, APP_ORIGIN: "http://localhost:3000" }, callback, false);
});

test("previews, incomplete metadata and operator settings block auth and storage", () => {
  for (const overrides of [
    { VERCEL_ENV: "preview" },
    { VERCEL_ENV: "" },
    { VERCEL_TARGET_ENV: "staging" },
    { VERCEL: "" },
    { MIGRATION_DATABASE_URL: secrets.DATABASE_URL },
    { OWNER_GITHUB_ID: "123" },
    { ALLOW_SYNTHETIC_SEED: "yes" },
  ]) {
    const env = { ...production, APP_ORIGIN: "https://shop.example", ...overrides };
    config(env, "authConfig().callback", false);
    config(env, 'Boolean(databaseUrl("DATABASE_URL"))', false);
  }
  assert.equal(config(production, 'Boolean(databaseUrl("DATABASE_URL"))'), "true");
});

test("OAuth state and sessions are scoped to the database, provider application and verified subject", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "culina-session-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const entry = join(dir, "session.mjs");
  await (
    await import("esbuild")
  ).build({
    entryPoints: ["starter/lib/auth.ts"],
    outfile: entry,
    bundle: true,
    platform: "node",
    format: "esm",
    conditions: ["react-server"],
    plugins: [
      {
        name: "fixture",
        setup(builder) {
          builder.onResolve({ filter: /^next\/headers$/ }, () => ({
            path: "cookies",
            namespace: "test",
          }));
          builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({
            contents: "export const cookies=async()=>({get:()=>({value:globalThis.cookie})})",
          }));
        },
      },
    ],
  });
  run(
    { ...production, ...secrets },
    [
      "--input-type=module",
      "-e",
      `
 import {pathToFileURL} from "node:url";
 import assert from "node:assert/strict";
 const {startLogin,finishLogin,verifySession}=await import(pathToFileURL(process.argv[1]));
 let id=101,reads=0,now=Date.now();
 Date.now=()=>now;
 globalThis.fetch=async(url,options)=>{
   assert.equal(options.cache,"no-store");
   if(url==="https://github.com/login/oauth/access_token")return Response.json({access_token:"synthetic_access",expires_in:10,token_type:"bearer"});
   assert.equal(url,"https://api.github.com/user");
   reads++;
   return id?Response.json({id}):new Response(null,{status:401});
 };
 const {redirect,cookie}=startLogin();
 const login=()=>finishLogin("synthetic",redirect.searchParams.get("state"),cookie);
 const db=process.env.DATABASE_URL;
 process.env.DATABASE_URL=db+"_other";
 assert.equal(await login(),null);
 process.env.DATABASE_URL=db;
 const result=await login();
 assert.equal(result.claim,null);
 globalThis.cookie=result.cookie;
 assert.deepEqual(await verifySession(),{provider:"github",subject:"101"});
 process.env.DATABASE_URL=db+"_other";
 assert.equal(await verifySession(),null);
 process.env.DATABASE_URL=db;
 process.env.GITHUB_CLIENT_ID="other";
 assert.equal(await verifySession(),null);
 process.env.GITHUB_CLIENT_ID="fixture";
 assert.equal(reads,2);
 id=202;
 assert.equal(await verifySession(),null);
 id=null;
 assert.equal(await verifySession(),null);
 now+=10000;
 assert.equal(await verifySession(),null);
 assert.equal(reads,4);
 id=101;
 const installation="10000000-0000-4000-8000-000000000001";
 const attempt="20000000-0000-4000-8000-000000000002";
 process.env.CULINA_INSTALLATION_ID=installation;
 const pending=startLogin(attempt);
 assert.ok(!pending.redirect.href.includes(attempt) && !pending.cookie.includes(attempt));
 const finish=()=>finishLogin("synthetic",pending.redirect.searchParams.get("state"),pending.cookie);
 assert.equal(await login(),null);
 const candidate=await finish();
 assert.equal(candidate.claim,attempt);
 globalThis.cookie=candidate.cookie;
 assert.deepEqual(await verifySession(),candidate.user);
 process.env.CULINA_INSTALLATION_ID="30000000-0000-4000-8000-000000000003";
 assert.equal(await finish(),null);
 assert.equal(await verifySession(),null);
 assert.equal(reads,6);
 `,
      entry,
    ],
    true,
  );
});
