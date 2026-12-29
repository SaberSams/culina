import { requireProduction, requireSandbox } from "../../starter/lib/deployment.mjs";

// Vercel runs this even when its system variables are disabled.
if (process.env.CULINA_DEMO_CONNECTED === "1") requireProduction();
else requireSandbox();
