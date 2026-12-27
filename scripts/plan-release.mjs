import { appendFileSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { releasePlan } from "./release-policy.mjs";

const path = "release-candidate.txt";
const {
  GITHUB_EVENT_NAME: event,
  GITHUB_REF: ref,
  GITHUB_BASE_REF: baseRef,
  BEFORE: before,
  REQUESTED: requested,
  PUBLISH: publish,
} = process.env;
let previous = "";
if (event === "push" && ref === "refs/heads/dev") {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(before)) throw Error("Expected a previous dev commit");
  // A branch creation push has a full-width zero ID and no previous pin.
  if (!/^0+$/.test(before) && git("ls-tree", "--name-only", before, "--", path))
    previous = git("show", before + ":" + path);
}
const plan = releasePlan({
  event,
  ref,
  baseRef,
  previous,
  requested,
  publish: publish === "true",
  candidate: readFileSync(path, "utf8").trim(),
});
for (const [key, value] of Object.entries(plan))
  appendFileSync(process.env.GITHUB_OUTPUT, key + "=" + value + "\n");
