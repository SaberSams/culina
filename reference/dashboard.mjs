// Opt-in only: the nine-archive reference consumes the public dashboard exports.
import { configureBusinessDashboard } from "@sabersams/culina-dashboard/server";
import { profiles } from "./profiles.mjs";
import { readFileSync } from "node:fs";
export { renderDashboardModule as render } from "@sabersams/culina-dashboard/server";
export const shellCss = readFileSync(
  new URL(import.meta.resolve("@sabersams/culina-dashboard/shell.css")),
  "utf8",
);

export function configure(profile, services, invalidate) {
  if (profile === "pantry") profile = "bakery";
  if (!Object.hasOwn(profiles, profile)) throw Error("Choose truck or bakery");
  return configureBusinessDashboard(profiles[profile], services, invalidate);
}
export const logos = new Map(
  Object.values(profiles).map(({ logo }) => [
    logo,
    readFileSync(new URL("." + logo, import.meta.url)),
  ]),
);
