import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";
import { listOrders } from "@/db/orders";
import { requireSession } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { formatMad } from "@/lib/money";
import { hasActiveFilters, ordersHref, parseOrderFilters } from "@/lib/order-filters";
import { ORDER_STATUSES, ORDER_STATUS_LABELS } from "@/lib/order-status";

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage({ searchParams }: PageProps<"/orders">) {
  await requireSession();
  const filters = parseOrderFilters(await searchParams);
  const orders = await listOrders(filters);

  return (
    <>
      <div className="page__heading">
        <h1>Orders</h1>
      </div>

      {/* A plain GET form: the filters live in the URL (/orders?status=shipped&q=rif).
          The key remounts the fields when the filters change, so they always show the URL's values. */}
      <form
        key={ordersHref(filters)}
        className="filters"
        action="/orders"
        method="get"
        role="search"
        aria-label="Filter orders"
      >
        <div className="field field--grow">
          <label htmlFor="orders-search">Search by customer or reference</label>
          <input id="orders-search" name="q" type="search" defaultValue={filters.search ?? ""} />
        </div>
        <div className="field">
          <label htmlFor="orders-status">Status</label>
          <select id="orders-status" name="status" defaultValue={filters.status ?? ""}>
            <option value="">All statuses</option>
            {ORDER_STATUSES.map((status) => (
              <option key={status} value={status}>
                {ORDER_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="filters__actions">
          <button type="submit" className="button button--primary">
            Apply filters
          </button>
          {hasActiveFilters(filters) && (
            <Link href="/orders" className="button">
              Clear filters
            </Link>
          )}
        </div>
      </form>

      <p className="muted" role="status">
        {orders.length === 1 ? "1 order" : `${orders.length} orders`}
      </p>

      {orders.length === 0 ? (
        <p className="empty">No orders match these filters.</p>
      ) : (
        <div className="table-scroll" role="region" aria-label="Orders table" tabIndex={0}>
          <table>
            <caption className="visually-hidden">Orders</caption>
            <thead>
              <tr>
                <th scope="col">Reference</th>
                <th scope="col">Customer</th>
                <th scope="col">City</th>
                <th scope="col">Status</th>
                <th scope="col" className="numeric">
                  Total
                </th>
                <th scope="col">Date</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id}>
                  <th scope="row">
                    <Link href={`/orders/${order.id}`}>{order.reference}</Link>
                  </th>
                  <td>{order.customerName}</td>
                  <td>{order.city}</td>
                  <td>
                    <StatusBadge status={order.status} />
                  </td>
                  <td className="numeric">{formatMad(order.totalCentimes)}</td>
                  <td>
                    <time dateTime={order.placedAt.toISOString()}>{formatDate(order.placedAt)}</time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
