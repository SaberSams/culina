import { homedir } from "node:os";
import { join } from "node:path";
import { setupPrompts } from "./neon-input.ts";
import { hosted } from "../lib/environment.ts";
import { resolveBusinessSettings } from "../lib/config.ts";
import { exportRuntime, loadPlan, runNeonSetup } from "./neon-setup.ts";
import { connection } from "../lib/storage.ts";

let guidance =
  "Run npm run setup:neon locally in a private terminal. Optionally specify a profile name.";
async function main() {
  const profile = process.argv[2] ?? "default";
  if (
    hosted() ||
    !process.stdin.isTTY ||
    !process.stderr.isTTY ||
    process.argv.length > 3 ||
    !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(profile)
  )
    throw Error();
  const directory = join(homedir(), ".culina-" + profile);
  const prompts = setupPrompts(process.stdin, process.stderr);
  let admin, owner, authority;
  try {
    guidance = "Use the selected Neon connection, branch Auth URL and verified owner user ID.";
    admin = await prompts.connection(process.env.DATABASE_URL_UNPOOLED);
    authority = await prompts.authUrl();
    owner = await prompts.ownerId();
    resolveBusinessSettings("bootstrap");
    if (
      !(await prompts.confirm(
        "Prepare this empty database or resume this installation",
        admin,
        owner,
        authority,
      ))
    ) {
      console.log("Cancelled. No database changes.");
      return;
    }
  } finally {
    prompts.close();
  }
  guidance =
    "Check the private setup profile, database, auth branch, owner and role permissions. Retry with the same inputs.";
  const { plan, resume } = loadPlan(directory, owner, authority, admin);
  await runNeonSetup(connection, plan, admin, resume, (stage) =>
    console.log("Setup checkpoint [" + stage + "]"),
  );
  exportRuntime(directory, plan);
  console.log(
    "Storage ready. Import only ~/.culina-" +
      profile +
      "/vercel.env in your hosting project or copy it to .env.local.",
  );
  console.log(
    "Keep operator.env private and offline. Trust the site origin in Neon Auth. Sign in at /admin.",
  );
}
main().catch(() => {
  console.error(guidance);
  process.exitCode = 1;
});
