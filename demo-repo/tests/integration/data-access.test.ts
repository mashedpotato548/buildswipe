import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../scripts/migrate.mjs";
import { seed } from "../../scripts/seed.mjs";
import { closePool } from "@/db/client";
import { listCustomers } from "@/db/customers";
import { isDatabaseUp } from "@/db/health";
import { getOrder, listOrders } from "@/db/orders";

// These tests need a real PostgreSQL database and are skipped without one:
//
//   TEST_DATABASE_URL=postgres://... npm test
//
// tests/integration/global-setup.ts has already migrated and seeded it, so
// the expected values below come straight from db/seed-data.mjs.
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("data access (needs TEST_DATABASE_URL)", () => {
  beforeAll(() => {
    // The application code reads DATABASE_URL; point it at the test database.
    process.env.DATABASE_URL = databaseUrl;
  });

  afterAll(async () => {
    await closePool();
  });

  describe("migrate and seed", () => {
    it("have nothing left to do on a second run and do not duplicate rows", async () => {
      expect(await migrate(databaseUrl!)).toEqual([]);
      expect(await seed(databaseUrl!)).toEqual({ customers: 13, orders: 40, orderItems: 100 });
      expect(await listOrders()).toHaveLength(40);
      expect(await listCustomers()).toHaveLength(13);
    });
  });

  describe("listOrders", () => {
    it("returns every order, newest first, with its total in centimes", async () => {
      const orders = await listOrders();
      expect(orders).toHaveLength(40);
      expect(orders[0]).toEqual({
        id: 40,
        reference: "AT-2026-0040",
        customerName: "Oriental Supplies Co.",
        city: "Oujda",
        status: "pending",
        totalCentimes: 224750,
        placedAt: new Date("2026-11-26T11:15:00.000Z"),
      });
      expect(orders.at(-1)?.reference).toBe("AT-2026-0001");
      const times = orders.map((order) => order.placedAt.getTime());
      expect([...times].sort((a, b) => b - a)).toEqual(times);
    });

    it("filters by status", async () => {
      const shipped = await listOrders({ status: "shipped" });
      expect(shipped).toHaveLength(7);
      expect(shipped.every((order) => order.status === "shipped")).toBe(true);
    });

    it("searches the customer name, ignoring case", async () => {
      const orders = await listOrders({ search: "menara" });
      expect(orders).toHaveLength(3);
      expect(orders.every((order) => order.customerName === "Menara Catering Services")).toBe(true);
    });

    it("searches the reference", async () => {
      const orders = await listOrders({ search: "at-2026-0007" });
      expect(orders.map((order) => order.reference)).toEqual(["AT-2026-0007"]);
    });

    it("combines status and search", async () => {
      const orders = await listOrders({ status: "cancelled", search: "Maison Zellige" });
      expect(orders.map((order) => order.reference)).toEqual(["AT-2026-0018"]);
    });

    it("treats % and _ in the search as ordinary characters", async () => {
      expect(await listOrders({ search: "%" })).toEqual([]);
      expect(await listOrders({ search: "AT_2026" })).toEqual([]);
    });
  });

  describe("getOrder", () => {
    it("returns the order with its line items in order", async () => {
      const order = await getOrder(1);
      expect(order).toMatchObject({
        reference: "AT-2026-0001",
        customerName: "Souss Valley Market",
        city: "Agadir",
        status: "delivered",
        totalCentimes: 514250,
      });
      expect(order?.items).toEqual([
        { position: 1, sku: "SUG-CON-2K", description: "Sugar cone, 2 kg", quantity: 8, unitPriceCentimes: 2475 },
        { position: 2, sku: "DAT-MJL-5K", description: "Medjool dates, 5 kg box", quantity: 11, unitPriceCentimes: 44950 },
      ]);
    });

    it("returns null for an unknown id", async () => {
      expect(await getOrder(999_999)).toBeNull();
    });
  });

  describe("listCustomers", () => {
    it("returns every customer by name with its number of orders", async () => {
      const customers = await listCustomers();
      expect(customers).toHaveLength(13);
      expect(customers[0]).toEqual({
        id: 11,
        name: "Atlantic Breeze Restaurants",
        city: "Essaouira",
        contactEmail: "orders@atlantic-breeze.example",
        orderCount: 4,
      });
      expect(customers.reduce((sum, customer) => sum + customer.orderCount, 0)).toBe(40);
    });

    it("sorts accented names where a reader expects them", async () => {
      const names = (await listCustomers()).map((customer) => customer.name);
      expect(names.slice(2, 5)).toEqual(["Corniche Bakery Group", "Épicerie du Détroit", "Maison Zellige, SARL"]);
    });

    it("includes customers that have no order yet", async () => {
      const customers = await listCustomers();
      expect(customers.find((customer) => customer.name === "Toubkal Mountain Lodge")?.orderCount).toBe(0);
    });
  });

  describe("isDatabaseUp", () => {
    it("is true when the database answers", async () => {
      expect(await isDatabaseUp()).toBe(true);
    });
  });
});
