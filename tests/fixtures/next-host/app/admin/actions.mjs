"use server";
import { dashboard } from "../../host.mjs";

export async function dispatch(command, input) {
  return dashboard.action(command, input);
}

// A native form exercises the actual Next.js Server Action transport in the
// synthetic harness; no unauthenticated fixture login or mutation endpoint.
export async function saveFixtureRecipe() {
  await dispatch("recipe", { intent: "create", body: { name: "Test Recipe" } });
}
