import { Pool, type QueryResultRow } from "pg";
import { getDatabaseUrl } from "@/lib/env";

// One connection pool per server process. It is kept on globalThis because
// `next dev` reloads modules on every change and would otherwise open a new
// pool each time. It is created on first use, so building needs no database.
const globalForDb = globalThis as typeof globalThis & { atlasPool?: Pool };

function getPool(): Pool {
  globalForDb.atlasPool ??= new Pool({
    connectionString: getDatabaseUrl(),
    max: 5,
    // Fail fast (the health check answers 503) instead of hanging when the database is down.
    connectionTimeoutMillis: 5_000,
  });
  return globalForDb.atlasPool;
}

/** Runs one parameterised statement and returns its rows. Always pass values as params, never in the SQL text. */
export async function query<Row extends QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<Row[]> {
  const result = await getPool().query<Row>(text, [...params]);
  return result.rows;
}

/** For tests and scripts that must let the process exit. */
export async function closePool(): Promise<void> {
  const pool = globalForDb.atlasPool;
  globalForDb.atlasPool = undefined;
  await pool?.end();
}
