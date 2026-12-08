import "server-only";
import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { appSecret } from "./env";
import { AppError } from "./errors";

/**
 * One root secret (`APP_SECRET`) and one derived key per purpose, so a token
 * signed for one use can never be replayed for another, and the founder has a
 * single value to keep safe.
 */
export type SecretPurpose = "github-connect" | "github-intent" | "workflow-run";

function keyFor(purpose: SecretPurpose): Buffer {
  const root = appSecret();
  if (!root) throw new AppError("notConfigured");
  return Buffer.from(hkdfSync("sha256", root, "buildswipe", purpose, 32));
}

function mac(purpose: SecretPurpose, payload: string): Buffer {
  return createHmac("sha256", keyFor(purpose)).update(payload).digest();
}

/** A short-lived, tamper-proof value: `payload.signature`, both base64url. */
export function signToken<T extends Record<string, unknown>>(
  purpose: SecretPurpose,
  data: T,
  ttlSeconds: number,
  now = Date.now(),
): string {
  const payload = Buffer.from(JSON.stringify({ ...data, exp: Math.floor(now / 1000) + ttlSeconds })).toString(
    "base64url",
  );
  return `${payload}.${mac(purpose, payload).toString("base64url")}`;
}

/** `null` for anything forged, altered, expired or signed for another purpose. */
export function readToken<T extends Record<string, unknown>>(
  purpose: SecretPurpose,
  token: string | null | undefined,
  now = Date.now(),
): T | null {
  if (!token || token.length > 2048) return null;
  const [payload, signature, ...rest] = token.split(".");
  if (!payload || !signature || rest.length > 0) return null;
  const expected = mac(purpose, payload);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const { exp, ...data } = parsed as Record<string, unknown>;
    if (typeof exp !== "number" || exp * 1000 < now) return null;
    return data as T;
  } catch {
    return null;
  }
}

export function randomId(bytes = 16): string {
  return randomBytes(bytes).toString("base64url");
}
