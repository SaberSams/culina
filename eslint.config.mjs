import js from "@eslint/js";
import ts from "typescript-eslint";
import globals from "globals";
export default [
  { ignores: ["**/dist/**", "**/coverage/**", "**/.next/**", "**/next-env.d.ts"] },
  js.configs.recommended,
  ...ts.configs.recommended.map((config) => ({
    ...config,
    files: ["**/*.ts", "packages/dashboard/src/**/*.tsx", "starter/**/*.tsx", "apps/demo/**/*.tsx"],
  })),
  {
    files: ["starter/**/*.ts", "starter/**/*.tsx", "apps/demo/**/*.tsx"],
    languageOptions: { globals: { ...globals.nodeBuiltin, ...globals.browser } },
  },
  { files: ["**/*.mjs"], languageOptions: { globals: globals.nodeBuiltin } },
  {
    files: ["tests/fixtures/next-host/**/*.js"],
    languageOptions: { globals: globals.nodeBuiltin },
  },
  { files: ["reference/client.mjs"], languageOptions: { globals: globals.browser } },
  {
    files: ["packages/core/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { regex: "^[^.]", message: "Core must work without platform or library dependencies." },
          ],
        },
      ],
    },
  },
];
