import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { setupTarget, initializePlatform } from "../starter/scripts/initialize.ts";
import { requireInstallation } from "../starter/lib/installation.ts";
import { runtimeAccess } from "../starter/lib/runtime-access.ts";
import { pendingClaim, acceptOwner } from "../starter/lib/owner-claim.ts";

const id = randomUUID();
const runtime = "postgresql://app%2Druntime:fixture@localhost/app%2Ddb";
const direct = "postgresql://operator:fixture@127.0.0.1/app-db";
test.beforeEach(() => {
  process.env.CULINA_INSTALLATION_ID = id;
});

test("setup binds a valid UUID, decoded database and distinct logins without retaining URLs", () => {
  assert.deepEqual(setupTarget(runtime, direct), {
    id,
    database: "app-db",
    runtime: "app-runtime",
    operator: "operator",
  });
  for (const other of [
    direct.replace("operator", "app-runtime"),
    direct.replace("app-db", "other"),
    direct + "?user=other",
    direct + "?database=other",
    direct + "?options=other",
    direct + "?sslmode=verify-full&sslmode=disable",
  ])
    assert.throws(() => setupTarget(runtime, other));
  delete process.env.CULINA_INSTALLATION_ID;
  assert.throws(() => setupTarget(runtime, direct));
  process.env.CULINA_INSTALLATION_ID = "unknown";
  assert.throws(() => setupTarget(runtime, direct));
});

test("two same-named databases cannot pass the transaction lock check or start setup", async () => {
  const calls = [];
  let challenge;
  const operator = {
    async transaction(work) {
      return work({
        async exec(sql) {
          calls.push(sql);
        },
        async query(sql, args) {
          calls.push(sql);
          if (sql.includes("pg_advisory_xact_lock")) challenge = args[0];
          return { rows: [{}] };
        },
      });
    },
  };
  let observed;
  const reader = {
    transaction: (work) =>
      work({
        async exec(sql) {
          calls.push(sql);
        },
        async query(sql, args) {
          calls.push(sql);
          if (sql.includes("pg_try_advisory_xact_lock")) {
            observed = args[0];
            return { rows: [{ matches: false }] };
          }
          return { rows: [{ bound: true, restricted: true }] };
        },
      }),
  };
  await assert.rejects(
    initializePlatform(operator, reader, setupTarget(runtime, direct), {
      kind: "init",
      ownerGithubId: "101",
    }),
    /targets differ/,
  );
  assert.match(challenge, /^-?[0-9]+$/);
  assert.equal(challenge, observed);
  assert.ok(calls.some((s) => s.includes("READ ONLY")));
  assert.doesNotMatch(
    calls.join("\n"),
    /\b(?:CREATE|UPDATE|DELETE|INSERT|ALTER|GRANT|DROP)\s+(?:ON|TABLE|SCHEMA|INTO|FROM|public\.)/i,
  );
});

test("only unbound legacy installations can run without an expected ID", async () => {
  const reader = (managed, stage, matches = true) => ({
    async query(sql, args) {
      assert.match(sql, /^SELECT /);
      if (sql.includes("to_regnamespace")) return { rows: [{ managed }] };
      assert.deepEqual(args, [id]);
      return { rows: [{ matches, stage }] };
    },
  });
  await requireInstallation(reader(true, "ready"));
  for (const stage of ["core", "configured", "installed", "unknown"])
    await assert.rejects(requireInstallation(reader(true, stage)), /unavailable/);
  await assert.rejects(requireInstallation(reader(true, "ready", false)), /unavailable/);
  await assert.rejects(requireInstallation(reader(false)), /unavailable/);
  delete process.env.CULINA_INSTALLATION_ID;
  await assert.rejects(requireInstallation(reader(true, "ready")), /unavailable/);
  await requireInstallation(reader(false));
});

test("pending ownership blocks ordinary storage and binds the attempt to the installed ID", async () => {
  const claim = randomUUID();
  const row = { matches: true, stage: "ready", owner_pending: true, claim_id: null };
  const reader = {
    async query(sql, args) {
      if (sql.includes("to_regnamespace")) return { rows: [{ managed: true }] };
      assert.deepEqual(args, [id]);
      return { rows: [row] };
    },
  };
  await assert.rejects(requireInstallation(reader), /unavailable/);
  const missing = Error("web route unavailable");
  await assert.rejects(
    requireInstallation(reader, () => {
      throw missing;
    }),
    (error) => error === missing,
  );
  assert.notEqual(await pendingClaim(reader), await pendingClaim(reader));
  row.claim_id = claim;
  assert.equal(await pendingClaim(reader), claim);
  row.owner_pending = false;
  assert.equal(await pendingClaim(reader), null);
  await requireInstallation(reader);
  await assert.rejects(pendingClaim({ query: async () => ({ rows: [] }) }), /unavailable/);
});

test("only a verified numeric GitHub subject can be submitted for the bound attempt", async () => {
  const attempt = randomUUID();
  let calls = 0;
  const reader = {
    async query(sql, args) {
      calls++;
      assert.match(sql, /^SELECT culina_setup\.accept_owner/);
      assert.deepEqual(args, [id, attempt, "101"]);
      return { rows: [{ accepted: calls === 1 }] };
    },
  };
  const github = { provider: "github", subject: "101" };
  for (const user of [
    { ...github, provider: "google" },
    { ...github, subject: "0101" },
    { ...github, subject: "name" },
  ])
    assert.equal(await acceptOwner(reader, user, attempt), false);
  assert.equal(calls, 0);
  assert.equal(await acceptOwner(reader, github, attempt), true);
  assert.equal(await acceptOwner(reader, github, attempt), false);
});

test("preflight tolerates grants still to be applied but rejects excess column access", async () => {
  const check = (field, readable, editable) =>
    runtimeAccess(
      {
        async query(sql) {
          if (sql.includes("pg_attribute"))
            return {
              rows: [
                {
                  relation: "culina_setup.installation",
                  field,
                  readable,
                  editable,
                  insertable: false,
                  removable: false,
                  unsafe: false,
                },
              ],
            };
          return { rows: [{ permitted: true }] };
        },
      },
      { managed: true, beforeGrants: true },
    );
  assert.equal(await check("stage", false, false), true);
  assert.equal(await check("stage", true, false), true);
  assert.equal(await check("stage", true, true), false);
  assert.equal(await check("initial_owner", true, false), false);
});
