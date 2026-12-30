import { execFileSync } from "node:child_process";
import { hosted } from "../starter/lib/deployment.mjs";
import { installer } from "./server.mjs";

if (hosted()) throw Error("Run the installer separately from the storefront.");
const env = process.env;
const config = {
  origin: env.CULINA_INSTALLER_ORIGIN,
  revision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  vercel: {
    id: env.CULINA_VERCEL_CLIENT_ID,
    secret: env.CULINA_VERCEL_CLIENT_SECRET,
    slug: env.CULINA_VERCEL_INTEGRATION,
  },
  neon: { id: env.CULINA_NEON_CLIENT_ID, secret: env.CULINA_NEON_CLIENT_SECRET },
};
installer(config).listen(4310, "127.0.0.1");
