import { compareNames } from "@/lib/names";
import { query } from "./client";

export type CustomerSummary = {
  id: number;
  name: string;
  city: string;
  contactEmail: string;
  orderCount: number;
};

/**
 * Every customer with its number of orders, in alphabetical order. The list
 * is sorted here rather than with ORDER BY because the result of ORDER BY on
 * text depends on the collation the database was created with.
 */
export async function listCustomers(): Promise<CustomerSummary[]> {
  const rows = await query<{
    id: number;
    name: string;
    city: string;
    contact_email: string;
    // COUNT() returns a bigint, which the pg driver hands over as a string.
    order_count: string;
  }>(
    `SELECT c.id, c.name, c.city, c.contact_email, COUNT(o.id) AS order_count
     FROM customers c
     LEFT JOIN orders o ON o.customer_id = c.id
     GROUP BY c.id`,
  );
  return rows
    .map((row) => ({
      id: row.id,
      name: row.name,
      city: row.city,
      contactEmail: row.contact_email,
      orderCount: Number(row.order_count),
    }))
    .sort((a, b) => compareNames(a.name, b.name));
}
