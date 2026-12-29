// Each invocation starts a new process on the disposable host fixture and uses fresh leases.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { withDatabase } from "@sabersams/culina-db";

const expected = process.argv[2];
const runtime = process.env.DATABASE_URL;
const migration = process.env.MIGRATION_DATABASE_URL;
for (const [raw, suffix] of [
  [runtime, "_rt"],
  [migration, "_op"],
]) {
  const url = new URL(raw);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, process.env.CULINA_CI_PORT);
  assert.match(url.pathname, /^\/starter_[a-f0-9]{12}_0$/);
  assert.equal(url.username, url.pathname.slice(1) + suffix);
}
const { connection } = await import(pathToFileURL(resolve("lib/storage.ts")).href);
const { initializePlatform, setupTarget } = await import(
  pathToFileURL(resolve("scripts/initialize.ts")).href
);
const target = setupTarget(runtime, migration);
const operation = { kind: "init", ownerGithubId: process.env.OWNER_GITHUB_ID };
const stopped = Error("Synthetic interruption");
const attempt = (rollback = false) =>
  withDatabase(connection(migration), (writer) =>
    withDatabase(connection(runtime), (reader) =>
      initializePlatform(
        rollback
          ? {
              transaction: (work) =>
                writer.transaction(async (tx) => {
                  assert.equal(await work(tx), "configured");
                  throw stopped;
                }),
            }
          : writer,
        reader,
        target,
        operation,
        (stage) => {
          assert.equal(stage, expected);
          throw stopped;
        },
      ),
    ),
  );
const interrupt = (rollback) => assert.rejects(attempt(rollback), (e) => e === stopped);
if (expected === "ready") await Promise.all([interrupt(false), interrupt(false)]);
else await interrupt(expected === "backout");
