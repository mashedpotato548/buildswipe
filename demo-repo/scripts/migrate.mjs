// Applies the SQL files of db/migrations/ in file-name order, each one once.
// Usage: npm run db:migrate   (reads DATABASE_URL)

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

const MIGRATIONS_DIR = path.join(import.meta.dirname, "..", "db", "migrations");
// Any fixed number: it stops two migration runs from working at the same time.
const ADVISORY_LOCK_ID = 428_001;

/**
 * @param {string} databaseUrl
 * @returns {Promise<string[]>} the files applied by this run (empty when up to date)
 */
export async function migrate(databaseUrl) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [ADVISORY_LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename   text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const { rows } = await client.query("SELECT filename FROM schema_migrations");
    const alreadyApplied = new Set(rows.map((row) => row.filename));

    const files = (await readdir(MIGRATIONS_DIR)).filter((file) => file.endsWith(".sql")).sort();
    const applied = [];
    for (const file of files) {
      if (alreadyApplied.has(file)) continue;
      const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
      // A migration and its bookkeeping row succeed or fail together.
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${file} failed: ${error instanceof Error ? error.message : error}`);
      }
      applied.push(file);
    }
    return applied;
  } finally {
    await client.end();
  }
}

const runDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (runDirectly) {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL is not set. See .env.example.");
    process.exit(1);
  }
  try {
    const applied = await migrate(databaseUrl);
    for (const file of applied) console.log(`applied ${file}`);
    console.log(applied.length === 0 ? "Database is up to date." : `Applied ${applied.length} migration(s).`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
