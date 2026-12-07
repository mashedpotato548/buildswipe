// The session is a small signed token kept in a cookie:
//
//   base64url(JSON payload) + "." + base64url(HMAC-SHA256(payload part, secret))
//
// It is signed, not encrypted: the browser can read the e-mail address but
// cannot change it without invalidating the signature. This file is pure
// (no cookies, no environment); src/lib/auth.ts connects it to Next.js.

import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "atlas_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // one week

export type Session = {
  email: string;
  /** Expiry as seconds since the Unix epoch (UTC). */
  expiresAt: number;
};

function sign(payloadPart: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(payloadPart).digest();
}

export function createSessionToken(email: string, secret: string, now: Date = new Date()): string {
  const session: Session = {
    email,
    expiresAt: Math.floor(now.getTime() / 1000) + SESSION_MAX_AGE_SECONDS,
  };
  const payloadPart = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `${payloadPart}.${sign(payloadPart, secret).toString("base64url")}`;
}

/** Returns the session when the token is intact, signed with this secret and not expired; otherwise null. */
export function verifySessionToken(
  token: string | undefined,
  secret: string,
  now: Date = new Date(),
): Session | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadPart, signaturePart] = parts;

  const expected = sign(payloadPart, secret);
  const received = Buffer.from(signaturePart, "base64url");
  // Compare in constant time so the signature cannot be guessed byte by byte.
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof payload !== "object" || payload === null) return null;
  const { email, expiresAt } = payload as Record<string, unknown>;
  if (typeof email !== "string" || typeof expiresAt !== "number") return null;
  if (expiresAt * 1000 <= now.getTime()) return null;

  return { email, expiresAt };
}
