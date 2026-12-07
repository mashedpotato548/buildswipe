import { describe, expect, it } from "vitest";
import { customers, orders } from "../db/seed-data.mjs";
import { isOrderStatus } from "@/lib/order-status";

// The sample data is what every demo and every end-to-end trial starts from.
describe("seed data", () => {
  it("has 13 customers and 40 orders with unique ids, names and references", () => {
    expect(customers).toHaveLength(13);
    expect(orders).toHaveLength(40);
    expect(new Set(customers.map((customer) => customer.id)).size).toBe(13);
    expect(new Set(customers.map((customer) => customer.name)).size).toBe(13);
    expect(new Set(orders.map((order) => order.id)).size).toBe(40);
    expect(new Set(orders.map((order) => order.reference)).size).toBe(40);
  });

  it("only uses known statuses, and uses each of them", () => {
    expect(orders.every((order) => isOrderStatus(order.status))).toBe(true);
    expect(new Set(orders.map((order) => order.status)).size).toBe(5);
  });

  it("links every order to an existing customer", () => {
    const customerIds = new Set(customers.map((customer) => customer.id));
    expect(orders.every((order) => customerIds.has(order.customerId))).toBe(true);
  });

  it("gives every order one to four lines with distinct products and whole centimes", () => {
    for (const order of orders) {
      expect(order.items.length).toBeGreaterThanOrEqual(1);
      expect(order.items.length).toBeLessThanOrEqual(4);
      expect(new Set(order.items.map((item) => item.sku)).size).toBe(order.items.length);
      for (const item of order.items) {
        expect(Number.isInteger(item.unitPriceCentimes)).toBe(true);
        expect(item.quantity).toBeGreaterThan(0);
      }
    }
  });

  it("uses fixed dates in UTC, in increasing order", () => {
    expect(orders[0].placedAt).toBe("2026-09-01T08:15:00.000Z");
    expect(orders[39].placedAt).toBe("2026-11-26T11:15:00.000Z");
    const times = orders.map((order) => Date.parse(order.placedAt));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });
});
