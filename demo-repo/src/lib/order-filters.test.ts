import { describe, expect, it } from "vitest";
import {
  hasActiveFilters,
  ordersHref,
  parseOrderFilters,
  parseOrderId,
  toContainsPattern,
} from "./order-filters";

describe("parseOrderFilters", () => {
  it("returns no filter for an empty query", () => {
    expect(parseOrderFilters({})).toEqual({});
  });

  it("reads a known status and a search text", () => {
    expect(parseOrderFilters({ status: "shipped", q: "menara" })).toEqual({
      status: "shipped",
      search: "menara",
    });
  });

  it("ignores an unknown status", () => {
    expect(parseOrderFilters({ status: "lost" })).toEqual({});
    expect(parseOrderFilters({ status: "" })).toEqual({});
  });

  it("trims the search and ignores a blank one", () => {
    expect(parseOrderFilters({ q: "  AT-2026  " })).toEqual({ search: "AT-2026" });
    expect(parseOrderFilters({ q: "   " })).toEqual({});
  });

  it("uses the first value when a parameter is repeated", () => {
    expect(parseOrderFilters({ status: ["pending", "shipped"], q: ["a", "b"] })).toEqual({
      status: "pending",
      search: "a",
    });
  });

  it("caps the search length", () => {
    expect(parseOrderFilters({ q: "x".repeat(500) }).search).toHaveLength(100);
  });
});

describe("hasActiveFilters", () => {
  it("is true as soon as one filter is set", () => {
    expect(hasActiveFilters({})).toBe(false);
    expect(hasActiveFilters({ status: "pending" })).toBe(true);
    expect(hasActiveFilters({ search: "rif" })).toBe(true);
  });
});

describe("ordersHref", () => {
  it("links to the plain list without filters", () => {
    expect(ordersHref()).toBe("/orders");
  });

  it("encodes the filters in the query string", () => {
    expect(ordersHref({ status: "shipped", search: "Maison Zellige, SARL" })).toBe(
      "/orders?status=shipped&q=Maison+Zellige%2C+SARL",
    );
  });

  it("round-trips through parseOrderFilters", () => {
    const filters = { status: "delivered", search: "Épicerie du Détroit" } as const;
    const query = Object.fromEntries(new URL(ordersHref(filters), "http://localhost").searchParams);
    expect(parseOrderFilters(query)).toEqual(filters);
  });
});

describe("toContainsPattern", () => {
  it("wraps the text in wildcards", () => {
    expect(toContainsPattern("rif")).toBe("%rif%");
  });

  it("escapes the characters that are special in LIKE", () => {
    expect(toContainsPattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
});

describe("parseOrderId", () => {
  it("accepts positive integers", () => {
    expect(parseOrderId("1")).toBe(1);
    expect(parseOrderId("40")).toBe(40);
  });

  it("rejects everything else", () => {
    for (const raw of ["", "0", "-1", "1.5", "abc", "12abc", "007", "99999999999"]) {
      expect(parseOrderId(raw)).toBeNull();
    }
  });
});
