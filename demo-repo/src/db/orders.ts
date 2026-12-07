import { toContainsPattern, type OrderFilters } from "@/lib/order-filters";
import type { OrderStatus } from "@/lib/order-status";
import { query } from "./client";

export type OrderSummary = {
  id: number;
  reference: string;
  customerName: string;
  city: string;
  status: OrderStatus;
  /** Sum of the line items, in centimes. */
  totalCentimes: number;
  placedAt: Date;
};

export type OrderItem = {
  position: number;
  sku: string;
  description: string;
  quantity: number;
  unitPriceCentimes: number;
};

export type OrderDetail = OrderSummary & { items: OrderItem[] };

type OrderRow = {
  id: number;
  reference: string;
  customer_name: string;
  city: string;
  status: OrderStatus;
  // SUM() returns a bigint, which the pg driver hands over as a string.
  total_centimes: string;
  placed_at: Date;
};

const toOrderSummary = (row: OrderRow): OrderSummary => ({
  id: row.id,
  reference: row.reference,
  customerName: row.customer_name,
  city: row.city,
  status: row.status,
  totalCentimes: Number(row.total_centimes),
  placedAt: row.placed_at,
});

const ORDER_SUMMARY_SELECT = `
  SELECT o.id, o.reference, c.name AS customer_name, c.city, o.status, o.placed_at,
         COALESCE(SUM(i.quantity * i.unit_price_centimes), 0) AS total_centimes
  FROM orders o
  JOIN customers c ON c.id = o.customer_id
  LEFT JOIN order_items i ON i.order_id = o.id
`;

/** Orders matching the filters, newest first. */
export async function listOrders(filters: OrderFilters = {}): Promise<OrderSummary[]> {
  const rows = await query<OrderRow>(
    `${ORDER_SUMMARY_SELECT}
     WHERE ($1::text IS NULL OR o.status = $1)
       AND ($2::text IS NULL OR c.name ILIKE $2 ESCAPE '\\' OR o.reference ILIKE $2 ESCAPE '\\')
     GROUP BY o.id, c.id
     ORDER BY o.placed_at DESC, o.id DESC`,
    [filters.status ?? null, filters.search ? toContainsPattern(filters.search) : null],
  );
  return rows.map(toOrderSummary);
}

/** One order with its line items, or null when the id does not exist. */
export async function getOrder(id: number): Promise<OrderDetail | null> {
  const [row] = await query<OrderRow>(
    `${ORDER_SUMMARY_SELECT}
     WHERE o.id = $1
     GROUP BY o.id, c.id`,
    [id],
  );
  if (!row) return null;

  const items = await query<{
    position: number;
    sku: string;
    description: string;
    quantity: number;
    unit_price_centimes: number;
  }>(
    `SELECT position, sku, description, quantity, unit_price_centimes
     FROM order_items
     WHERE order_id = $1
     ORDER BY position`,
    [id],
  );

  return {
    ...toOrderSummary(row),
    items: items.map((item) => ({
      position: item.position,
      sku: item.sku,
      description: item.description,
      quantity: item.quantity,
      unitPriceCentimes: item.unit_price_centimes,
    })),
  };
}
