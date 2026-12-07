import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

/**
 * The database as the services see it. Production uses node-postgres, the
 * unit tests use PGlite in memory: both satisfy this type.
 */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** A `Db` or an open transaction on it. */
export type DbOrTx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];
