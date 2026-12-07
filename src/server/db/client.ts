import "server-only";
import { attachDatabasePool } from "@vercel/functions";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { databaseUrl } from "../env";
import * as schema from "./schema";
import type { Db } from "./types";

/**
 * One connection pool per server instance, as Neon recommends on Vercel
 * (TCP + pool, `attachDatabasePool` so idle connections are released before
 * the function is suspended). Kept on `globalThis` so a hot reload in
 * development does not open a second pool.
 */
const holder = globalThis as typeof globalThis & { __buildswipeDb?: Db };

export class DatabaseNotConfigured extends Error {
  constructor() {
    super("The database is not configured.");
    this.name = "DatabaseNotConfigured";
  }
}

export function getDb(): Db {
  if (holder.__buildswipeDb) return holder.__buildswipeDb;
  const connectionString = databaseUrl();
  if (!connectionString) throw new DatabaseNotConfigured();
  const pool = new Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX) || 5,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 10_000,
  });
  // An idle client dropped by the server must not crash the process.
  pool.on("error", () => {});
  attachDatabasePool(pool);
  holder.__buildswipeDb = drizzle({ client: pool, schema }) as unknown as Db;
  return holder.__buildswipeDb;
}
