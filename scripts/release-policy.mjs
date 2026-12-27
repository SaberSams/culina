import assert from "node:assert/strict";

// Earlier versions remain valid for adoption and historical archive inspection.
export function channel(version) {
  if (version === "0.1.0" || version === "0.2.0") return "latest";
  assert.equal(typeof version, "string");
  assert.equal(version, version.trim());
  assert.match(version, /^(?:0\.1\.0-rc\.(?:[2-9]|[1-9]\d+)|0\.2\.0-rc\.[1-9]\d*)$/);
  return "rc";
}

export function releasePlan({ event, ref, baseRef, candidate, previous, requested, publish }) {
  const manual = event === "workflow_dispatch";
  const dev = ref === "refs/heads/dev";
  const main = ref === "refs/heads/main";
  assert.equal(channel(candidate), "rc");
  const stable = candidate.split("-")[0];
  // PRs to main rehearse the stable artifact without any publication permissions.
  const target = main || (event === "pull_request" && baseRef === "main") ? stable : candidate;
  const version = manual && requested ? requested : target;
  const tag = channel(version);
  assert.equal(version, target, "Stage only the pinned candidate or its stable promotion");

  if (event === "push" && dev && previous && candidate !== previous) {
    assert.equal(channel(previous), "rc");
    const series = (v) => BigInt(v.split(".")[1]);
    const rc = (v) => BigInt(v.split(".").at(-1));
    assert.ok(
      series(candidate) > series(previous) ||
        (series(candidate) === series(previous) && rc(candidate) > rc(previous)),
      "Increment the release series or RC number",
    );
  }
  // A reviewed pin update stages archives only. Publication always requires dispatch.
  const release = manual && publish === true;
  if (release) {
    assert.ok(
      (dev && tag === "rc" && version === candidate) ||
        (main && tag === "latest" && requested === stable),
      "Only the pinned RC on dev or the explicitly requested stable version on main can be published",
    );
  }
  return { version, tag, release };
}
