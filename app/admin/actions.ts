"use server";
import type { Dispatch } from "../../lib/dashboard/index.ts";
import { exampleMode } from "../../lib/deployment.mjs";
import { dashboard } from "../../lib/host.ts";
export const dispatch: Dispatch = async (command, input) => {
  try {
    if (exampleMode()) return { ok: false, message: "The example database is read-only." };
    return await (await dashboard()).action(command, input);
  } catch {
    return { ok: false, message: "Unable to confirm change. Check access and current records." };
  }
};
