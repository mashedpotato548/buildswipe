import { createHmac, timingSafeEqual } from "node:crypto";
import type { Identity } from "../services/users";

/**
 * A signed cookie that stands in for the sign-in provider in automated tests.
 * It only works when `E2E_AUTH_SECRET` is set and the app is not hosted
 * (see `testAuthSecret` in src/server/env.ts).
 */
export const TEST_SESSION_COOKIE = "bs_test_session";

function sign(payload: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(payload).digest();
}

export function signTestSession(identity: Identity, secret: string): string {
  const payload = Buffer.from(JSON.stringify(identity)).toString("base64url");
  return `${payload}.${sign(payload, secret).toString("base64url")}`;
}

export function readTestSession(value: string | undefined, secret: string): Identity | null {
  if (!value) return null;
  const [payload, signature, ...rest] = value.split(".");
  if (!payload || !signature || rest.length > 0) return null;
  const expected = sign(payload, secret);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const { authId, email, name } = parsed as Record<string, unknown>;
    if (typeof authId !== "string" || typeof email !== "string") return null;
    return { authId, email, name: typeof name === "string" ? name : null };
  } catch {
    return null;
  }
}
