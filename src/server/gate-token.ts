import "server-only";
import { createHmac, randomBytes } from "node:crypto";

/** How long a member has to follow the link we hand them. */
export const GATE_ENTRY_SECONDS = 60;

/**
 * A one-time entry token for one preview's gate (see features/preview/gate-source.ts,
 * which checks it). Signed with that preview's own key: it opens nothing else.
 */
export function signGateEntry(keyHex: string, now = Date.now(), seconds = GATE_ENTRY_SECONDS): string {
  // The gate itself refuses a token that claims more than ten minutes.
  const exp = Math.floor(now / 1000) + Math.min(seconds, 540);
  const nonce = randomBytes(12).toString("base64url");
  const signature = createHmac("sha256", Buffer.from(keyHex, "hex")).update(`enter.${exp}.${nonce}`).digest("base64url");
  return `${exp}.${nonce}.${signature}`;
}

/** A value derived from the preview's key: stable for one preview, different for every other. */
export function deriveFromGateKey(keyHex: string, label: string): string {
  return createHmac("sha256", Buffer.from(keyHex, "hex")).update(`derive.${label}`).digest("hex").slice(0, 48);
}
