import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusBadge } from "@/components/status-badge";
import { getOrder } from "@/db/orders";
import { requireSession } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { formatMad, lineTotalCentimes } from "@/lib/money";
import { parseOrderId } from "@/lib/order-filters";

export const metadata: Metadata = { title: "Order details" };

export default async function OrderPage({ params }: PageProps<"/orders/[id]">) {
  await requireSession();
  const id = parseOrderId((await params).id);
  const order = id === null ? null : await getOrder(id);
  if (!order) notFound();

  return (
    <>
      <p>
        <Link href="/orders">Back to orders</Link>
      </p>
      <div className="page__heading">
        <h1>Order {order.reference}</h1>
        <StatusBadge status={order.status} />
      </div>

      <dl className="facts">
        <div>
          <dt>Customer</dt>
          <dd>{order.customerName}</dd>
        </div>
        <div>
          <dt>City</dt>
          <dd>{order.city}</dd>
        </div>
        <div>
          <dt>Placed on</dt>
          <dd>
            <time dateTime={order.placedAt.toISOString()}>{formatDateTime(order.placedAt)}</time>
          </dd>
        </div>
        <div>
          <dt>Total</dt>
          <dd>{formatMad(order.totalCentimes)}</dd>
        </div>
      </dl>

      <h2 id="line-items-heading">Line items</h2>
      <div className="table-scroll" role="region" aria-label="Line items table" tabIndex={0}>
        <table aria-labelledby="line-items-heading">
          <thead>
            <tr>
              <th scope="col">SKU</th>
              <th scope="col">Description</th>
              <th scope="col" className="numeric">
                Quantity
              </th>
              <th scope="col" className="numeric">
                Unit price
              </th>
              <th scope="col" className="numeric">
                Line total
              </th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.position}>
                <th scope="row">{item.sku}</th>
                <td>{item.description}</td>
                <td className="numeric">{item.quantity}</td>
                <td className="numeric">{formatMad(item.unitPriceCentimes)}</td>
                <td className="numeric">
                  {formatMad(lineTotalCentimes(item.quantity, item.unitPriceCentimes))}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={4}>
                Order total
              </th>
              <td className="numeric">{formatMad(order.totalCentimes)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
