import { describe, expect, it } from "vitest";
import { createSessionToken, SESSION_MAX_AGE_SECONDS, verifySessionToken } from "./session";

const SECRET = "unit-test-secret-not-used-anywhere";
const NOW = new Date("2026-11-30T10:00:00Z");
const EMAIL = "sara@atlas-trading.example";

describe("session token", () => {
  it("round-trips the e-mail address", () => {
    const token = createSessionToken(EMAIL, SECRET, NOW);
    expect(verifySessionToken(token, SECRET, NOW)).toEqual({
      email: EMAIL,
      expiresAt: Math.floor(NOW.getTime() / 1000) + SESSION_MAX_AGE_SECONDS,
    });
  });

  it("is deterministic for the same input", () => {
    expect(createSessionToken(EMAIL, SECRET, NOW)).toBe(createSessionToken(EMAIL, SECRET, NOW));
  });

  it("is rejected when signed with another secret", () => {
    const token = createSessionToken(EMAIL, "another-secret-entirely", NOW);
    expect(verifySessionToken(token, SECRET, NOW)).toBeNull();
  });

  it("is rejected when the payload was changed", () => {
    const [, signature] = createSessionToken(EMAIL, SECRET, NOW).split(".");
    const forgedPayload = Buffer.from(
      JSON.stringify({ email: "intruder@elsewhere.example", expiresAt: 9_999_999_999 }),
    ).toString("base64url");
    expect(verifySessionToken(`${forgedPayload}.${signature}`, SECRET, NOW)).toBeNull();
  });

  it("is rejected when the signature was changed", () => {
    const [payload, signature] = createSessionToken(EMAIL, SECRET, NOW).split(".");
    const flipped = (signature.startsWith("A") ? "B" : "A") + signature.slice(1);
    expect(verifySessionToken(`${payload}.${flipped}`, SECRET, NOW)).toBeNull();
    expect(verifySessionToken(`${payload}.`, SECRET, NOW)).toBeNull();
  });

  it("expires after the maximum age", () => {
    const token = createSessionToken(EMAIL, SECRET, NOW);
    const justBefore = new Date(NOW.getTime() + (SESSION_MAX_AGE_SECONDS - 1) * 1000);
    const atExpiry = new Date(NOW.getTime() + SESSION_MAX_AGE_SECONDS * 1000);
    expect(verifySessionToken(token, SECRET, justBefore)).not.toBeNull();
    expect(verifySessionToken(token, SECRET, atExpiry)).toBeNull();
  });

  it("rejects missing or malformed tokens", () => {
    for (const token of [undefined, "", "abc", "a.b.c", "not-base64.not-a-signature"]) {
      expect(verifySessionToken(token, SECRET, NOW)).toBeNull();
    }
  });

  it("rejects a correctly signed payload of the wrong shape", async () => {
    const { createHmac } = await import("node:crypto");
    const payload = Buffer.from(JSON.stringify({ user: "sara" })).toString("base64url");
    const signature = createHmac("sha256", SECRET).update(payload).digest("base64url");
    expect(verifySessionToken(`${payload}.${signature}`, SECRET, NOW)).toBeNull();
  });
});
