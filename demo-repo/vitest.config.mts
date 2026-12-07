import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    // Migrates and seeds TEST_DATABASE_URL once; does nothing when it is unset.
    globalSetup: ["tests/integration/global-setup.ts"],
  },
});
