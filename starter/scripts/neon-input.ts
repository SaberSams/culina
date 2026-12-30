import { createInterface } from "node:readline";
import { Writable, type Readable } from "node:stream";
import { neonDirect } from "../lib/neon.mjs";

// Keep one terminal session through confirmation. A paste can submit its own
// newline, and closing stdin between questions can lose the next prompt.
export function setupPrompts(source: Readable, screen: Writable) {
  let hidden = false;
  const output = new Writable({
    write(data, _encoding, done) {
      if (!hidden) screen.write(data);
      done();
    },
  });
  const input = createInterface({ input: source, output, terminal: true, historySize: 0 });
  let closed = false;
  input.on("close", () => {
    closed = true;
  });

  async function ask(prompt: string, secret = false) {
    if (closed) throw Error("Input closed");
    hidden = secret;
    screen.write(prompt);
    try {
      return await new Promise<string>((resolve, reject) => {
        const stop = () => reject(Error("Input closed"));
        input.once("close", stop);
        input.question("", (answer) => {
          input.off("close", stop);
          resolve(answer.trim());
        });
      });
    } finally {
      if (secret) screen.write("\n");
    }
  }

  async function connection(supplied?: string) {
    if (supplied) return neonDirect(supplied);
    for (;;) {
      const raw = await ask("Paste the Neon connection string (hidden): ", true);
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
      const id = await ask("Initial owner's numeric GitHub ID: ");
      if (/^[1-9][0-9]{0,19}$/.test(id)) return id;
      if (id) screen.write("Enter the numeric GitHub ID from api.github.com/users/USERNAME.\n");
    }
  }

  return { connection, ownerId, ask, close: () => input.close() };
}
