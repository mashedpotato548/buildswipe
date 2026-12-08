import path from "node:path";
import { defineConfig } from "vitest/config";

/** The slow, real run of the demo application in the local sandbox. Not part of `npm run check`. */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/support/empty.ts"),
    },
  },
  test: { environment: "node", include: ["tests/sandbox/**/*.test.ts"], testTimeout: 900_000, hookTimeout: 60_000 },
});
