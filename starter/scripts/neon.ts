import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { hosted } from "../lib/environment.ts";
import { resolveBusinessSettings } from "../lib/config.ts";
import { neonDirect } from "../lib/neon.mjs";
import { exportRuntime, loadPlan, runNeonSetup } from "./neon-setup.ts";

async function ask(prompt: string, hidden = false) {
  const output = hidden
    ? new Writable({
        write(_data, _encoding, done) {
          done();
        },
      })
    : process.stderr;
  process.stderr.write(prompt);
  const input = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  try {
    return (await input.question("")).trim();
  } finally {
    input.close();
    if (hidden) process.stderr.write("\n");
  }
}

let guidance =
  "Run setup:neon [profile] locally from a private terminal. Use --authorize-owner only after deployment.";
async function main() {
  const args = process.argv.slice(2);
  const authorize = args[0] === "--authorize-owner";
  if (authorize) args.shift();
  const profile = args[0] ?? "default";
  if (
    hosted() ||
    !process.stdin.isTTY ||
    !process.stderr.isTTY ||
    args.length > 1 ||
    !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(profile)
  )
    throw Error();
  const directory = join(homedir(), ".culina-" + profile);
  guidance =
    "Check the password-based Neon URL. Use the intended branch and database. Do not pass credentials on the command line.";
  const admin = authorize
    ? undefined
    : neonDirect(
        process.env.DATABASE_URL_UNPOOLED ||
          (await ask("Paste the Neon connection string (hidden): ", true)),
      );
  if (!authorize && !admin) throw Error();
  guidance = "Use the verified numeric GitHub account ID and the original private setup profile.";
  const owner = await ask("Initial owner's numeric GitHub ID: ");
  if (!/^[1-9][0-9]{0,19}$/.test(owner)) throw Error();
  if (!authorize) resolveBusinessSettings("bootstrap");
  const saved = authorize ? loadPlan(directory, owner) : undefined;
  const target = admin || new URL(saved!.plan.DATABASE_URL);
  const action = authorize
    ? "Authorize first sign-in"
    : "Prepare logins and initialize the empty database or resume setup";
  if (
    (await ask(
      action +
        " at " +
        target.hostname +
        target.pathname +
        " for GitHub ID " +
        owner +
        "? Type yes: ",
    )) !== "yes"
  ) {
    console.log("Cancelled. No database changes.");
    return;
  }
  const { connection } = await import("../lib/storage.ts");
  const { plan, resume } = saved ?? loadPlan(directory, owner, admin || undefined);
  guidance = authorize
    ? "Check the original profile and pending owner. Never reset membership or ownership."
    : "Check the selected empty database, administrator permissions and role collisions. Keep the private profile for retries.";
  const login = await runNeonSetup(
    connection,
    plan,
    authorize ? { kind: "authorize-owner" } : { kind: "init", admin: admin!, resume },
    (stage) => {
      guidance =
        "Check role access and setup history. Retry with the same profile, target and initial settings.";
      console.log("Culina setup checkpoint [" + stage + "]");
    },
  );
  if (authorize) {
    console.log(
      "Authorization issued. Start a new GitHub sign-in at /admin/sign-in and finish within 15 minutes.",
    );
    return;
  }
  guidance =
    "Storage verified. Check private profile permissions and repeat setup to recover the Vercel export.";
  exportRuntime(directory, plan);
  console.log("Storage verified. Private profile: ~/.culina-" + profile + "/");
  console.log("Keep operator.env offline. Add GitHub OAuth settings to Production.");
  console.log(
    "If your integration lets you choose " +
      login +
      ", select it and import only CULINA_INSTALLATION_ID and SESSION_KEY from vercel.env.",
  );
  console.log(
    "If it injects the database owner, stop that project's owner injection and import all of vercel.env into Production. Keep the database.",
  );
  console.log(
    "After a protected deployment, for a pending first owner run npm run setup:neon -- --authorize-owner " +
      profile,
  );
}

main().catch(() => {
  // Do not log driver, file or URL exceptions, even when connection parsing fails.
  console.error(guidance);
  process.exitCode = 1;
});
