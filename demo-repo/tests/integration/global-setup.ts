import { migrate } from "../../scripts/migrate.mjs";
import { seed } from "../../scripts/seed.mjs";

// Runs once before the test files. With TEST_DATABASE_URL set, the database
// is migrated and loaded with the sample data, so the integration tests can
// rely on the rows of db/seed-data.mjs. Without it, nothing happens and those
// tests are skipped.
export default async function setup() {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) return;
  await migrate(databaseUrl);
  await seed(databaseUrl);
}
