"use server";
import type { Dispatch } from "@sabersams/culina-dashboard";
import { dashboard } from "../../lib/host.ts";
export const dispatch: Dispatch = async (command, input) => {
  try {
    return await (await dashboard()).action(command, input);
  } catch {
    return { ok: false, message: "Unable to confirm change. Check access and current records." };
  }
};
