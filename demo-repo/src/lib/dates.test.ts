import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime } from "./dates";

describe("formatDate", () => {
  it("formats the UTC day", () => {
    expect(formatDate(new Date("2026-11-28T14:05:00Z"))).toBe("28 Nov 2026");
    expect(formatDate(new Date("2026-09-01T08:15:00Z"))).toBe("1 Sep 2026");
  });

  it("does not shift the day for instants written with another offset", () => {
    // 00:30 in Casablanca (UTC+1) is still the previous day in UTC.
    expect(formatDate(new Date("2026-10-05T00:30:00+01:00"))).toBe("4 Oct 2026");
  });
});

describe("formatDateTime", () => {
  it("adds the UTC time with leading zeros", () => {
    expect(formatDateTime(new Date("2026-09-01T08:05:00Z"))).toBe("1 Sep 2026, 08:05 UTC");
  });
});
