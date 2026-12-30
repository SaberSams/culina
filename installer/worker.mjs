import { connection } from "../starter/lib/storage.ts";
import { managedDatabase } from "../starter/scripts/managed-database.ts";
import { operate } from "./operate.mjs";

// No HTTP listener, browser inputs, inherited provider configuration, or stdout.
// Send only progress checkpoints back to the installer.
process.once("message", async (job) => {
  try {
    await operate(
      job,
      (...args) => managedDatabase(connection, ...args),
      (state) => process.send(state),
    );
  } catch {
    process.exitCode = 1;
  } finally {
    process.disconnect();
  }
});
