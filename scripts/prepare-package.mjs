import { copyFileSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

if (dirname(process.cwd()) !== fileURLToPath(new URL("../packages", import.meta.url)))
  throw Error("Run package preparation inside a Culina package");

rmSync("dist", { recursive: true, force: true });
// npm packs each workspace independently, including when lifecycle scripts are disabled.
copyFileSync(new URL("../LICENSE", import.meta.url), "LICENSE");
