import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // The demo customer application: a separate project with its own tooling.
    "demo-repo/**",
    // Tiny stand-in "customer applications" run by the sandbox tests.
    "tests/support/fixtures/**",
  ]),
]);

export default eslintConfig;
