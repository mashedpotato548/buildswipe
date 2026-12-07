import { describe, expect, it } from "vitest";
import { formatMad, lineTotalCentimes } from "./money";

describe("formatMad", () => {
  it("shows dirhams with two decimals and the currency code", () => {
    expect(formatMad(42500)).toBe("425.00 MAD");
    expect(formatMad(2475)).toBe("24.75 MAD");
    expect(formatMad(5)).toBe("0.05 MAD");
    expect(formatMad(0)).toBe("0.00 MAD");
  });

  it("groups thousands with commas", () => {
    expect(formatMad(123450)).toBe("1,234.50 MAD");
    expect(formatMad(100000000)).toBe("1,000,000.00 MAD");
    expect(formatMad(99999)).toBe("999.99 MAD");
  });

  it("keeps the sign of negative amounts", () => {
    expect(formatMad(-123450)).toBe("-1,234.50 MAD");
  });

  it("refuses amounts that are not whole centimes", () => {
    expect(() => formatMad(10.5)).toThrow();
    expect(() => formatMad(Number.NaN)).toThrow();
  });
});

describe("lineTotalCentimes", () => {
  it("multiplies quantity by unit price", () => {
    expect(lineTotalCentimes(3, 9850)).toBe(29550);
    expect(lineTotalCentimes(11, 44950)).toBe(494450);
  });
});
