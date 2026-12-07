// Loads the sample data of db/seed-data.mjs. Safe to run again: rows are
// matched on their fixed ids and updated in place, never duplicated.
// Usage: npm run db:seed   (reads DATABASE_URL; run db:migrate first)

import { pathToFileURL } from "node:url";
import pg from "pg";
import { customers, orders } from "../db/seed-data.mjs";

/**
 * @param {string} databaseUrl
 * @returns {Promise<{ customers: number, orders: number, orderItems: number }>} rows written
 */
export async function seed(databaseUrl) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("BEGIN");

    for (const customer of customers) {
      await client.query(
        `INSERT INTO customers (id, name, city, contact_email, created_at)
         VALUES ($1, $2, $3, $4, '2026-08-01T00:00:00Z')
         ON CONFLICT (id) DO UPDATE
           SET name = EXCLUDED.name, city = EXCLUDED.city,
               contact_email = EXCLUDED.contact_email, created_at = EXCLUDED.created_at`,
        [customer.id, customer.name, customer.city, customer.contactEmail],
      );
    }

    let orderItems = 0;
    for (const order of orders) {
      await client.query(
        `INSERT INTO orders (id, reference, customer_id, status, placed_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE
           SET reference = EXCLUDED.reference, customer_id = EXCLUDED.customer_id,
               status = EXCLUDED.status, placed_at = EXCLUDED.placed_at`,
        [order.id, order.reference, order.customerId, order.status, order.placedAt],
      );
      for (const item of order.items) {
        await client.query(
          `INSERT INTO order_items (order_id, position, sku, description, quantity, unit_price_centimes)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (order_id, position) DO UPDATE
             SET sku = EXCLUDED.sku, description = EXCLUDED.description,
                 quantity = EXCLUDED.quantity, unit_price_centimes = EXCLUDED.unit_price_centimes`,
          [order.id, item.position, item.sku, item.description, item.quantity, item.unitPriceCentimes],
        );
        orderItems += 1;
      }
      // Drop any extra line left on a sample order by an older version of the data.
      await client.query("DELETE FROM order_items WHERE order_id = $1 AND position > $2", [
        order.id,
        order.items.length,
      ]);
    }

    // The rows above carry explicit ids, so move the id counters past them:
    // the next row created by the application must not collide.
    for (const table of ["customers", "orders", "order_items"]) {
      await client.query(
        `SELECT setval(pg_get_serial_sequence('${table}', 'id'), (SELECT max(id) FROM ${table}))`,
      );
    }

    await client.query("COMMIT");
    return { customers: customers.length, orders: orders.length, orderItems };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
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
    const written = await seed(databaseUrl);
    console.log(
      `Seeded ${written.customers} customers, ${written.orders} orders and ${written.orderItems} order items.`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
