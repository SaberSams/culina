import { createInterface } from "node:readline";
import { Writable, type Readable } from "node:stream";
import { neonDirect } from "../lib/neon.mjs";

// Keep one terminal session through confirmation. A paste can submit its own
// newline, and closing stdin between questions can lose the next prompt.
export function setupPrompts(source: Readable, screen: Writable) {
  // Keep redraws and accidental credential pastes off the screen at every step.
  const output = new Writable({
    write(_data, _encoding, done) {
      done();
    },
  });
  const input = createInterface({ input: source, output, terminal: true, historySize: 0 });
  let closed = false;
  input.on("close", () => {
    closed = true;
  });

  function ask(prompt: string) {
    return new Promise<string>((resolve, reject) => {
      if (closed) throw Error("Input closed");
      const stop = () => reject(Error("Input closed"));
      input.once("close", stop);
      screen.write(prompt + "\n");
      input.question("", (answer) => {
        input.off("close", stop);
        resolve(answer.trim());
      });
    });
  }

  async function connection(supplied?: string) {
    if (supplied) return neonDirect(supplied);
    for (;;) {
      const raw = await ask("Paste the Neon connection string (hidden) and press Enter.");
      try {
        return neonDirect(raw);
      } catch {
        screen.write(
          "Use a Neon URL with password and sslmode=require or verify-full. Ctrl+C cancels.\n",
        );
      }
    }
  }

  async function ownerId() {
    for (;;) {
      const id = await ask("Enter the owner's numeric GitHub ID (hidden) and press Enter.");
      if (/^[1-9][0-9]{0,19}$/.test(id)) return id;
      if (id) screen.write("Enter the numeric GitHub ID from api.github.com/users/USERNAME.\n");
    }
  }

  async function confirm(action: string, target: URL, owner: string) {
    screen.write("\n" + action + "\n");
    screen.write("Database: " + target.hostname + target.pathname + "\n");
    screen.write("GitHub ID: " + owner + "\n");
    for (;;) {
      const answer = await ask("Type yes to proceed or no to cancel (hidden), then press Enter.");
      if (answer) return answer === "yes";
    }
  }

  return { connection, ownerId, confirm, close: () => input.close() };
}
