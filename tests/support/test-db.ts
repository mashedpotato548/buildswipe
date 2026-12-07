import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/server/db/schema";
import type { Db } from "@/server/db/types";
import { createOrg } from "@/server/services/orgs";
import { upsertUser } from "@/server/services/users";
import type { Viewer } from "@/server/tenant";

/** A fresh in-memory Postgres with the real migrations applied. */
export async function createTestDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  return { db: db as unknown as Db, close: () => client.close() };
}

export async function addUser(db: Db, handle: string, name?: string): Promise<Viewer> {
  return upsertUser(db, {
    authId: `test_${handle}`,
    email: `${handle}@example.com`,
    name: name ?? handle,
  });
}

/** Two companies that must never see each other. */
export async function twoCompanies(db: Db) {
  const alice = await addUser(db, "alice");
  const bob = await addUser(db, "bob");
  const acme = await createOrg(db, alice, "Acme");
  const globex = await createOrg(db, bob, "Globex");
  return { alice, bob, acme, globex };
}
