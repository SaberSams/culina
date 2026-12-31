// Keep native modules and the in-process example database on the server.
const operatorKeys = [
  "MIGRATION_DATABASE_URL",
  "OWNER_NEON_ID",
  "ALLOW_SYNTHETIC_SEED",
  "CULINA_NEON_API_KEY",
  "CULINA_VERCEL_TOKEN",
];
if (operatorKeys.some((key) => process.env[key]))
  throw Error("Remove setup credentials from the web application");
export default {
  serverExternalPackages: ["@electric-sql/pglite"],
  outputFileTracingIncludes: {
    "/*": [
      "./.sample/bakery.tar.gz",
      "./node_modules/@electric-sql/pglite/dist/*.wasm",
      "./node_modules/@electric-sql/pglite/dist/*.data",
    ],
  },
  experimental: { cpus: 2 },
};
