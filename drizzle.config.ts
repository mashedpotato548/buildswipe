import { defineConfig } from "drizzle-kit";

// `npm run db:generate` only reads the schema; no database is needed.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
});
