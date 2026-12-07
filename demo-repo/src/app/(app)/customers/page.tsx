import type { Metadata } from "next";
import Link from "next/link";
import { listCustomers } from "@/db/customers";
import { requireSession } from "@/lib/auth";
import { ordersHref } from "@/lib/order-filters";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage() {
  await requireSession();
  const customers = await listCustomers();

  return (
    <>
      <div className="page__heading">
        <h1>Customers</h1>
      </div>
      <p className="muted" role="status">
        {customers.length === 1 ? "1 customer" : `${customers.length} customers`}
      </p>

      <div className="table-scroll" role="region" aria-label="Customers table" tabIndex={0}>
        <table>
          <caption className="visually-hidden">Customers</caption>
          <thead>
            <tr>
              <th scope="col">Customer</th>
              <th scope="col">City</th>
              <th scope="col">Contact e-mail</th>
              <th scope="col" className="numeric">
                Orders
              </th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {customers.map((customer) => (
              <tr key={customer.id}>
                <th scope="row">{customer.name}</th>
                <td>{customer.city}</td>
                <td>{customer.contactEmail}</td>
                <td className="numeric">{customer.orderCount}</td>
                <td>
                  {customer.orderCount > 0 && (
                    <Link
                      href={ordersHref({ search: customer.name })}
                      aria-label={`View orders of ${customer.name}`}
                    >
                      View orders
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
