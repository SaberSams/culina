import { connection } from "../lib/storage.ts";
import { managedDatabase } from "./managed-database.ts";
import { runManaged } from "./managed-providers.mjs";

const ok = await runManaged(process.env, (...args) => managedDatabase(connection, ...args));
if (!ok) process.exitCode = 1;
