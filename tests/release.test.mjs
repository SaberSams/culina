import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { channel, releasePlan } from "../scripts/release-policy.mjs";

const dev = {
  event: "push",
  ref: "refs/heads/dev",
  candidate: "0.2.0-rc.1",
  previous: "0.1.0-rc.6",
};
const manual = { ...dev, event: "workflow_dispatch", publish: true };
const stable = { ...manual, ref: "refs/heads/main", requested: "0.2.0" };

test("a series change stages but cannot publish on push or pull request", () => {
  assert.deepEqual(releasePlan(dev), { version: dev.candidate, tag: "rc", release: false });
  for (const patch of [
    { previous: "" },
    { previous: dev.candidate },
    { candidate: "0.2.0-rc.2", previous: dev.candidate },
    { event: "pull_request", publish: true },
    { ref: "refs/heads/topic", publish: true },
  ]) {
    assert.equal(releasePlan({ ...dev, ...patch }).release, false);
  }
  assert.deepEqual(releasePlan({ ...dev, ref: stable.ref }), {
    version: "0.2.0",
    tag: "latest",
    release: false,
  });
  assert.deepEqual(
    releasePlan({
      ...dev,
      event: "pull_request",
      ref: "refs/pull/1/merge",
      baseRef: "main",
      publish: true,
    }),
    { version: "0.2.0", tag: "latest", release: false },
  );
  assert.throws(() => releasePlan({ ...dev, previous: "0.2.0-rc.4" }));
  assert.throws(() => releasePlan({ ...dev, candidate: "0.1.0-rc.7", previous: dev.candidate }));
});
test("manual publication stays on the pinned version and proper branch", () => {
  assert.equal(releasePlan(manual).release, true);
  assert.deepEqual(releasePlan(stable), { version: "0.2.0", tag: "latest", release: true });
  assert.equal(releasePlan({ ...stable, publish: false }).release, false);
  for (const patch of [
    { requested: "0.2.0" },
    { requested: dev.previous },
    { ref: stable.ref },
    { ref: "refs/heads/topic" },
    { requested: "0.2.0-rc.1\nextra=true" },
  ]) {
    assert.throws(() => releasePlan({ ...manual, ...patch }));
  }
  assert.throws(() => releasePlan({ ...stable, requested: "0.1.0" }));
  assert.throws(() => releasePlan({ ...stable, requested: "" }));
});
test("historical releases remain readable and unsupported versions are rejected", () => {
  for (const version of ["0.1.0", "0.2.0"]) assert.equal(channel(version), "latest");
  for (const version of ["0.1.0-rc.6", "0.2.0-rc.1", "0.2.0-rc.123"])
    assert.equal(channel(version), "rc");
  for (const version of ["0.1.0-rc.1", "0.2.0-rc.0", "0.2.0-rc.01", "0.3.0", "0.2.1", "0.2.0\n"])
    assert.throws(() => channel(version));
});

test("dev push planner accepts branch creation and checks subsequent pins", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "culina-release-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const planner = fileURLToPath(new URL("../scripts/plan-release.mjs", import.meta.url));
  const output = join(cwd, "output");
  const pin = join(cwd, "release-candidate.txt");
  function plan(before, candidate, failure) {
    writeFileSync(pin, candidate + "\n");
    rmSync(output, { force: true });
    const result = spawnSync(process.execPath, [planner], {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: "push",
        GITHUB_REF: dev.ref,
        GITHUB_OUTPUT: output,
        BEFORE: before,
        PUBLISH: "true",
      },
    });
    if (failure) {
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, failure);
      assert.equal(existsSync(output), false);
    } else {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(readFileSync(output, "utf8"), `version=${candidate}\ntag=rc\nrelease=false\n`);
    }
  }

  // Creation must work without a Git history, but still validate the pin.
  for (const length of [40, 64]) plan("0".repeat(length), dev.candidate);
  plan("0".repeat(64), "0.2.0", /AssertionError/);
  for (const bad of ["", "0".repeat(39), "0".repeat(65), "x".repeat(40)])
    plan(bad, dev.candidate, /Expected a previous dev commit/);

  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "--quiet");
  writeFileSync(pin, dev.candidate + "\n");
  git("add", "release-candidate.txt");
  git(
    "-c",
    "user.name=CI",
    "-c",
    "user.email=ci@example.invalid",
    "commit",
    "--no-gpg-sign",
    "-m",
    "Pin candidate",
  );
  const before = git("rev-parse", "HEAD");
  plan(before, dev.candidate);
  plan(before, "0.2.0-rc.2");
  plan(before, dev.previous, /Increment the release series or RC number/);
});
