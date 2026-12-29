import { randomUUID } from "node:crypto";

// Reserved names only. Neither this fixture nor the operator checker contacts a provider.
export const directHost = "ep-synthetic.us-east-2.aws.neon.example";
export const poolHost = directHost.replace("ep-synthetic.", "ep-synthetic-pooler.");
export const registeredCallback = "https://shop.example/auth/callback";
export const operator = {
  CULINA_INSTALLATION_ID: randomUUID(),
  APP_ORIGIN: "https://shop.example",
  DATABASE_URL: `postgresql://runtime:fixture-private-app@${poolHost}/shop?sslmode=verify-full&channel_binding=require`,
  MIGRATION_DATABASE_URL: `postgresql://operator:fixture-private-op@${directHost}/shop?sslmode=verify-full`,
};
