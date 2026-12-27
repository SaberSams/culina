import { fileURLToPath } from "node:url";

const connected = process.env.CULINA_DEMO_CONNECTED === "1";
export default {
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  experimental: { cpus: 2 },
  // Exclude every authenticated route and action from the public sandbox build.
  pageExtensions: ["demo.tsx", "demo.ts", ...(connected ? ["connected.tsx", "connected.ts"] : [])],
};
