import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { appSecret } from "./env";
import { AppError } from "./errors";

/**
 * Encryption at rest for the few secrets we must keep: the test values a CTO
 * types for previews (PROMPT_MVP §7) and each preview's gate key.
 * AES-256-GCM with a key derived from APP_SECRET for this purpose only.
 * `context` (which repository, which name) is authenticated with the value:
 * a ciphertext copied to another row cannot be decrypted there.
 */
export type SealPurpose = "preview-values" | "preview-gate";

function keyFor(purpose: SealPurpose): Buffer {
  const root = appSecret();
  if (!root) throw new AppError("notConfigured");
  return Buffer.from(hkdfSync("sha256", root, "buildswipe", `seal:${purpose}`, 32));
}

export function seal(purpose: SealPurpose, context: string, plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(purpose), iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

/** `null` when the value was altered, moved to another context, or sealed with another key. */
export function unseal(purpose: SealPurpose, context: string, sealed: string): string | null {
  const [version, iv, tag, body, ...rest] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || body === undefined || rest.length > 0) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", keyFor(purpose), Buffer.from(iv, "base64url"));
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch (error) {
    if (error instanceof AppError) throw error;
    return null;
  }
}
