import { describe, expect, it } from "vitest";
import { parseEmail } from "./email";

describe("parseEmail", () => {
  it("accepts a plain address", () => {
    expect(parseEmail("sara@atlas-trading.example")).toBe("sara@atlas-trading.example");
  });

  it("trims and lower-cases", () => {
    expect(parseEmail("  Sara@Atlas-Trading.Example ")).toBe("sara@atlas-trading.example");
  });

  it("rejects text that is not an address", () => {
    for (const input of ["", "   ", "sara", "sara@", "@atlas.example", "sara@atlas", "sa ra@atlas.example", "a@b@c.example"]) {
      expect(parseEmail(input)).toBeNull();
    }
  });

  it("rejects values that are not text, such as an uploaded file", () => {
    expect(parseEmail(null)).toBeNull();
    expect(parseEmail(undefined)).toBeNull();
    expect(parseEmail(42)).toBeNull();
  });

  it("rejects addresses that are too long", () => {
    expect(parseEmail(`${"a".repeat(250)}@b.example`)).toBeNull();
  });
});
