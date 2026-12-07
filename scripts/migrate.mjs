// Applies the versioned migrations in ./drizzle before the app is built.
// On Vercel this runs at each deployment (the "build" script); without a
// database URL (a laptop, a test run without database) it does nothing.
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

// Migrations need a direct connection; the pooled one is the fallback.
const url = process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL?.trim();

if (!url) {
  console.log("[migrate] No database configured: skipped.");
} else {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder: "./drizzle" });
    console.log("[migrate] Database is up to date.");
  } catch (error) {
    // The message only: a connection string must never reach the build log.
    console.error("[migrate] Failed:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
