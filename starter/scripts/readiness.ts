import { guidance, readiness } from "../lib/readiness.ts";
import { connection } from "../lib/storage.ts";

const state = await readiness(connection);
const message = `Culina readiness [${state}] ${guidance[state]}`;
if (state === "ready") console.log(message);
else {
  console.error(message);
  process.exitCode = 1;
}
